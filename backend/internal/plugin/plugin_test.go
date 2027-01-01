package plugin

import (
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestPluginLifecycleAndAction(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/version":
			_, _ = w.Write([]byte(`{"major":"1","minor":"30","gitVersion":"v1.30.3","platform":"linux/amd64"}`))
		case "/apis/metrics.k8s.io/v1beta1/nodes":
			_, _ = w.Write([]byte(`{"items":[]}`))
		case "/api/v1/namespaces":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"default"},"status":{"phase":"Active"}}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	h := NewHandler()
	lc := map[string]any{
		"connection": map[string]any{
			"id": "conn-1",
			"external_config": map[string]any{
				"auth_mode": "kubeconfig",
			},
			"connection_secrets": map[string]any{
				"kubeconfig_content": `{"current-context":"test","clusters":[{"name":"c","cluster":{"server":"` + srv.URL + `"}}],"contexts":[{"name":"test","context":{"cluster":"c","user":"u","namespace":"default"}}],"users":[{"name":"u","user":{"token":"tok-123456"}}]}`,
			},
		},
	}

	actionRes, err := h.Dispatch("connection/action", map[string]any{
		"connection": lc["connection"],
		"action":     map[string]any{"id": "parse-kubeconfig"},
	}, nil)
	if err != nil {
		t.Fatalf("parse-kubeconfig failed: %v", err)
	}
	actMap := actionRes.(map[string]any)
	if !actMap["success"].(bool) || !strings.Contains(actMap["message"].(string), "v1.30.3") {
		t.Fatalf("unexpected parse-kubeconfig result: %+v", actMap)
	}

	var events []string
	_, err = h.Dispatch("connection/connect", lc, func(name string, _ any) {
		events = append(events, name)
	})
	if err != nil {
		t.Fatalf("connect failed: %v", err)
	}
	if len(events) != 1 || events[0] != "k8s/connectionChanged" {
		t.Fatalf("expected connectionChanged event, got %v", events)
	}

	nsRes, err := h.Dispatch("k8s/namespaces/list", map[string]any{"connectionId": "conn-1"}, nil)
	if err != nil {
		t.Fatalf("namespaces/list failed: %v", err)
	}
	if nsRes == nil {
		t.Fatal("expected namespaces result")
	}

	_, err = h.Dispatch("connection/disconnect", map[string]any{"connectionId": "conn-1"}, nil)
	if err != nil {
		t.Fatalf("disconnect failed: %v", err)
	}
	if _, err = h.Dispatch("k8s/status", map[string]any{"connectionId": "conn-1"}, nil); err == nil {
		t.Fatal("expected error after disconnect")
	}
}

func startTestSOCKS5Proxy(t *testing.T, targetAddr string) (string, int) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen SOCKS5 proxy: %v", err)
	}
	var mu sync.Mutex
	active := map[net.Conn]struct{}{}
	track := func(c net.Conn) {
		mu.Lock()
		active[c] = struct{}{}
		mu.Unlock()
	}
	untrack := func(c net.Conn) {
		mu.Lock()
		delete(active, c)
		mu.Unlock()
		_ = c.Close()
	}
	var wg sync.WaitGroup
	t.Cleanup(func() {
		_ = ln.Close()
		mu.Lock()
		for c := range active {
			_ = c.Close()
		}
		mu.Unlock()
		wg.Wait()
	})
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			track(conn)
			wg.Add(1)
			go func(c net.Conn) {
				defer wg.Done()
				defer untrack(c)
				var hdr [2]byte
				if _, err := io.ReadFull(c, hdr[:]); err != nil || hdr[0] != 5 {
					return
				}
				methods := make([]byte, int(hdr[1]))
				if _, err := io.ReadFull(c, methods); err != nil {
					return
				}
				_, _ = c.Write([]byte{5, 0})

				var req [4]byte
				if _, err := io.ReadFull(c, req[:]); err != nil || req[0] != 5 || req[1] != 1 {
					return
				}
				switch req[3] {
				case 1:
					_, _ = io.CopyN(io.Discard, c, 4)
				case 3:
					var l [1]byte
					if _, err := io.ReadFull(c, l[:]); err != nil {
						return
					}
					_, _ = io.CopyN(io.Discard, c, int64(l[0]))
				case 4:
					_, _ = io.CopyN(io.Discard, c, 16)
				default:
					return
				}
				var portBuf [2]byte
				if _, err := io.ReadFull(c, portBuf[:]); err != nil {
					return
				}
				_ = binary.BigEndian.Uint16(portBuf[:])

				up, err := net.Dial("tcp", targetAddr)
				if err != nil {
					_, _ = c.Write([]byte{5, 5, 0, 1, 0, 0, 0, 0, 0, 0})
					return
				}
				track(up)
				defer untrack(up)
				_, _ = c.Write([]byte{5, 0, 0, 1, 127, 0, 0, 1, 0, 0})
				var pwg sync.WaitGroup
				pwg.Add(2)
				go func() {
					defer pwg.Done()
					_, _ = io.Copy(up, c)
					if tc, ok := up.(*net.TCPConn); ok {
						_ = tc.CloseWrite()
					}
				}()
				go func() {
					defer pwg.Done()
					_, _ = io.Copy(c, up)
					if tc, ok := c.(*net.TCPConn); ok {
						_ = tc.CloseWrite()
					}
				}()
				pwg.Wait()
			}(conn)
		}
	}()
	addr := ln.Addr().(*net.TCPAddr)
	return addr.IP.String(), addr.Port
}

func TestManifestDeclaresProxyRoute(t *testing.T) {
	manifestPath := filepath.Join("..", "..", "..", "manifest.json")
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatalf("read manifest.json: %v", err)
	}
	var manifest struct {
		Contributions []struct {
			Type       string `json:"type"`
			ID         string `json:"id"`
			ProxyRoute bool   `json:"proxy_route"`
		} `json:"contributions"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatalf("parse manifest.json: %v", err)
	}
	for _, c := range manifest.Contributions {
		if c.Type == "connection-provider" && c.ID == "io.github.sav7ng.kubernetes.connection" {
			if !c.ProxyRoute {
				t.Fatal("expected connection-provider io.github.sav7ng.kubernetes.connection to declare proxy_route: true")
			}
			return
		}
	}
	t.Fatal("connection-provider contribution not found in manifest.json")
}

func TestLifecycleAndMCPOverRuntimeSOCKS5Proxy(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/version":
			_, _ = w.Write([]byte(`{"major":"1","minor":"31","gitVersion":"v1.31.2","platform":"linux/amd64"}`))
		case "/apis/metrics.k8s.io/v1beta1/nodes":
			_, _ = w.Write([]byte(`{"items":[]}`))
		case "/api/v1/namespaces":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"default"},"status":{"phase":"Active"}}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	parsed, _ := url.Parse(srv.URL)
	proxyHost, proxyPort := startTestSOCKS5Proxy(t, parsed.Host)
	h := NewHandler()

	// 1. Kubeconfig mode (empty connection.host/port) with runtime.proxy
	kcLC := map[string]any{
		"connection": map[string]any{
			"id": "conn-proxy-kc",
			"external_config": map[string]any{
				"auth_mode": "kubeconfig",
			},
			"connection_secrets": map[string]any{
				"kubeconfig_content": `{"current-context":"proxy-ctx","clusters":[{"name":"c","cluster":{"server":"http://k8s-via-socks5.example.local:6443"}}],"contexts":[{"name":"proxy-ctx","context":{"cluster":"c","user":"u","namespace":"default"}}],"users":[{"name":"u","user":{"token":"tok-proxy-123456"}}]}`,
			},
		},
		"runtime": map[string]any{
			"host": "",
			"port": 0,
			"proxy": map[string]any{
				"type": "socks5",
				"host": proxyHost,
				"port": proxyPort,
			},
		},
	}

	testRes, err := h.Dispatch("connection/test", kcLC, nil)
	if err != nil {
		t.Fatalf("connection/test failed: %v", err)
	}
	if !testRes.(map[string]any)["success"].(bool) {
		t.Fatalf("expected connection/test success over SOCKS5, got: %+v", testRes)
	}

	actRes, err := h.Dispatch("connection/action", map[string]any{
		"connection": kcLC["connection"],
		"runtime":    kcLC["runtime"],
		"action":     map[string]any{"id": "parse-kubeconfig"},
	}, nil)
	if err != nil {
		t.Fatalf("parse-kubeconfig failed: %v", err)
	}
	if !strings.Contains(actRes.(map[string]any)["message"].(string), "v1.31.2") {
		t.Fatalf("expected live version probe via SOCKS5, got: %+v", actRes)
	}

	if _, err := h.Dispatch("connection/connect", kcLC, nil); err != nil {
		t.Fatalf("connection/connect failed: %v", err)
	}
	mcpRes, err := h.Dispatch("mcp/call", map[string]any{
		"lifecycle": kcLC,
		"tool":      "list_namespaces",
		"arguments": map[string]any{},
	}, nil)
	if err != nil {
		t.Fatalf("mcp/call failed: %v", err)
	}
	mcpText := mcpRes.(map[string]any)["content"].([]map[string]any)[0]["text"].(string)
	if !strings.Contains(mcpText, "default") {
		t.Fatalf("expected namespace 'default' from MCP over SOCKS5, got: %s", mcpText)
	}

	// 2. Token mode with logical runtime.host/port echoed alongside runtime.proxy
	tokLC := map[string]any{
		"connection": map[string]any{
			"id":   "conn-proxy-tok",
			"host": "k8s-via-socks5.example.local",
			"port": 6443,
			"external_config": map[string]any{
				"auth_mode": "token",
				"scheme":    "http",
			},
			"connection_secrets": map[string]any{
				"bearer_token": "tok-proxy-token-654321",
			},
		},
		"runtime": map[string]any{
			"host": "k8s-via-socks5.example.local",
			"port": 6443,
			"proxy": map[string]any{
				"type": "socks5",
				"host": proxyHost,
				"port": proxyPort,
			},
		},
	}
	tokTestRes, err := h.Dispatch("connection/test", tokLC, nil)
	if err != nil {
		t.Fatalf("token connection/test failed: %v", err)
	}
	if !tokTestRes.(map[string]any)["success"].(bool) {
		t.Fatalf("expected token connection/test success over SOCKS5, got: %+v", tokTestRes)
	}
}

func TestResolveEndpointDirectURLHostNotTreatedAsTunnel(t *testing.T) {
	var lc lifecycleParams
	lc.Connection.Host = "https://k8s-api.example.com:8443"
	lc.Connection.Port = 6443
	lc.Connection.ExternalConfig = map[string]any{
		"auth_mode": "token",
		"scheme":    "https",
	}
	lc.Connection.ConnectionSecrets = map[string]any{
		"bearer_token": "direct-token-123456",
	}
	lc.Runtime.Host = "https://k8s-api.example.com:8443"
	lc.Runtime.Port = 6443

	ep, err := resolveEndpoint(lc)
	if err != nil {
		t.Fatalf("resolveEndpoint failed: %v", err)
	}
	if ep.TunnelHost != "" || ep.TunnelPort != 0 {
		t.Fatalf("expected direct URL host not to be treated as tunnel, got host=%q port=%d", ep.TunnelHost, ep.TunnelPort)
	}
	if ep.Proxy != nil {
		t.Fatalf("expected nil proxy, got %+v", ep.Proxy)
	}
	if ep.ServerURL != "https://k8s-api.example.com:8443" {
		t.Fatalf("unexpected ServerURL: %s", ep.ServerURL)
	}
}
