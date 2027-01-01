package k8s

import (
	"bufio"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/binary"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

type mockSOCKS5Options struct {
	requireUser string
	requirePass string
	targetAddr  string
	onConnect   func(atyp byte, host string, port uint16)
}

func startMockSOCKS5Server(t *testing.T, opts mockSOCKS5Options) (string, int) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen mock SOCKS5: %v", err)
	}
	var wg sync.WaitGroup
	t.Cleanup(func() {
		_ = ln.Close()
		wg.Wait()
	})

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			wg.Add(1)
			go func(c net.Conn) {
				defer wg.Done()
				defer c.Close()
				handleMockSOCKS5Conn(c, opts)
			}(conn)
		}
	}()

	host, portStr, _ := net.SplitHostPort(ln.Addr().String())
	var port int
	for _, ch := range portStr {
		port = port*10 + int(ch-'0')
	}
	return host, port
}

func handleMockSOCKS5Conn(c net.Conn, opts mockSOCKS5Options) {
	var hdr [2]byte
	if _, err := io.ReadFull(c, hdr[:]); err != nil || hdr[0] != socks5Version {
		return
	}
	methods := make([]byte, int(hdr[1]))
	if _, err := io.ReadFull(c, methods); err != nil {
		return
	}

	needAuth := opts.requireUser != "" || opts.requirePass != ""
	if needAuth {
		hasUserPass := false
		for _, m := range methods {
			if m == socks5AuthUserPass {
				hasUserPass = true
				break
			}
		}
		if !hasUserPass {
			_, _ = c.Write([]byte{socks5Version, socks5AuthNoAccept})
			return
		}
		_, _ = c.Write([]byte{socks5Version, socks5AuthUserPass})
		var authHdr [2]byte
		if _, err := io.ReadFull(c, authHdr[:]); err != nil || authHdr[0] != socks5UserPassVer {
			return
		}
		user := make([]byte, int(authHdr[1]))
		if _, err := io.ReadFull(c, user); err != nil {
			return
		}
		var passLen [1]byte
		if _, err := io.ReadFull(c, passLen[:]); err != nil {
			return
		}
		pass := make([]byte, int(passLen[0]))
		if _, err := io.ReadFull(c, pass); err != nil {
			return
		}
		if string(user) != opts.requireUser || string(pass) != opts.requirePass {
			_, _ = c.Write([]byte{socks5UserPassVer, 0x01})
			return
		}
		_, _ = c.Write([]byte{socks5UserPassVer, 0x00})
	} else {
		_, _ = c.Write([]byte{socks5Version, socks5AuthNone})
	}

	var reqHdr [4]byte
	if _, err := io.ReadFull(c, reqHdr[:]); err != nil || reqHdr[0] != socks5Version || reqHdr[1] != socks5CmdConnect {
		return
	}
	var host string
	switch reqHdr[3] {
	case socks5AtypIPv4:
		var ip [4]byte
		if _, err := io.ReadFull(c, ip[:]); err != nil {
			return
		}
		host = net.IP(ip[:]).String()
	case socks5AtypIPv6:
		var ip [16]byte
		if _, err := io.ReadFull(c, ip[:]); err != nil {
			return
		}
		host = net.IP(ip[:]).String()
	case socks5AtypDomainName:
		var dlen [1]byte
		if _, err := io.ReadFull(c, dlen[:]); err != nil {
			return
		}
		domain := make([]byte, int(dlen[0]))
		if _, err := io.ReadFull(c, domain); err != nil {
			return
		}
		host = string(domain)
	default:
		_, _ = c.Write([]byte{socks5Version, 0x08, 0x00, socks5AtypIPv4, 0, 0, 0, 0, 0, 0})
		return
	}
	var portBuf [2]byte
	if _, err := io.ReadFull(c, portBuf[:]); err != nil {
		return
	}
	port := binary.BigEndian.Uint16(portBuf[:])
	if opts.onConnect != nil {
		opts.onConnect(reqHdr[3], host, port)
	}

	dialAddr := opts.targetAddr
	if dialAddr == "" {
		dialAddr = net.JoinHostPort(host, string(rune(0)))
	}
	upstream, err := net.DialTimeout("tcp", dialAddr, 3*time.Second)
	if err != nil {
		_, _ = c.Write([]byte{socks5Version, 0x05, 0x00, socks5AtypIPv4, 0, 0, 0, 0, 0, 0})
		return
	}
	defer upstream.Close()

	_, _ = c.Write([]byte{socks5Version, 0x00, 0x00, socks5AtypIPv4, 127, 0, 0, 1, 0, 0})
	pipeConns(c, upstream)
}

func startMockHTTPConnectProxy(t *testing.T, requireUser, requirePass, targetAddr string) (string, int) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen mock HTTP proxy: %v", err)
	}
	var wg sync.WaitGroup
	t.Cleanup(func() {
		_ = ln.Close()
		wg.Wait()
	})

	wantAuth := ""
	if requireUser != "" || requirePass != "" {
		wantAuth = "Basic " + base64.StdEncoding.EncodeToString([]byte(requireUser+":"+requirePass))
	}

	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			wg.Add(1)
			go func(c net.Conn) {
				defer wg.Done()
				defer c.Close()
				br := bufio.NewReader(c)
				req, err := http.ReadRequest(br)
				if err != nil || req.Method != http.MethodConnect {
					_, _ = io.WriteString(c, "HTTP/1.1 400 Bad Request\r\n\r\n")
					return
				}
				if wantAuth != "" && req.Header.Get("Proxy-Authorization") != wantAuth {
					_, _ = io.WriteString(c, "HTTP/1.1 407 Proxy Authentication Required\r\n\r\n")
					return
				}
				upstream, err := net.DialTimeout("tcp", targetAddr, 3*time.Second)
				if err != nil {
					_, _ = io.WriteString(c, "HTTP/1.1 502 Bad Gateway\r\n\r\n")
					return
				}
				defer upstream.Close()
				_, _ = io.WriteString(c, "HTTP/1.1 200 Connection Established\r\n\r\n")
				pipeConns(&bufferedConn{Conn: c, r: br}, upstream)
			}(conn)
		}
	}()

	host, portStr, _ := net.SplitHostPort(ln.Addr().String())
	var port int
	for _, ch := range portStr {
		port = port*10 + int(ch-'0')
	}
	return host, port
}

func pipeConns(a, b net.Conn) {
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		_, _ = io.Copy(b, a)
		if tc, ok := b.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()
	go func() {
		defer wg.Done()
		_, _ = io.Copy(a, b)
		if tc, ok := a.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()
	wg.Wait()
}

func generateTestCert(t *testing.T, dnsName string) (tls.Certificate, []byte) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: dnsName},
		DNSNames:     []string{dnsName},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyDER, _ := x509.MarshalECPrivateKey(key)
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER})
	tlsCert, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		t.Fatal(err)
	}
	return tlsCert, certPEM
}

func TestSOCKS5ProxyPreservesTLSSNI(t *testing.T) {
	const dnsName = "k8s-private.example.local"
	tlsCert, certPEM := generateTestCert(t, dnsName)

	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"major":"1","minor":"31","gitVersion":"v1.31.1","platform":"linux/amd64"}`))
	}))
	srv.TLS = &tls.Config{Certificates: []tls.Certificate{tlsCert}}
	srv.StartTLS()
	defer srv.Close()

	parsed, _ := url.Parse(srv.URL)
	var mu sync.Mutex
	var gotAtyp byte
	var gotHost string
	var gotPort uint16
	proxyHost, proxyPort := startMockSOCKS5Server(t, mockSOCKS5Options{
		targetAddr: parsed.Host,
		onConnect: func(atyp byte, host string, port uint16) {
			mu.Lock()
			gotAtyp, gotHost, gotPort = atyp, host, port
			mu.Unlock()
		},
	})

	client, err := NewClient(EndpointConfig{
		ServerURL: "https://" + dnsName + ":6443",
		Proxy: &ProxyConfig{
			Type: "socks5",
			Host: proxyHost,
			Port: proxyPort,
		},
		CACertPEM:   certPEM,
		InsecureTLS: false,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}

	var ver VersionInfo
	if apiErr := client.DoJSON(context.Background(), http.MethodGet, "/version", nil, nil, &ver); apiErr != nil {
		t.Fatalf("SOCKS5 TLS request failed: %v", apiErr)
	}
	if ver.GitVersion != "v1.31.1" {
		t.Fatalf("unexpected version: %+v", ver)
	}

	mu.Lock()
	defer mu.Unlock()
	if gotAtyp != socks5AtypDomainName || gotHost != dnsName || gotPort != 6443 {
		t.Fatalf("expected SOCKS5 domain CONNECT to %s:6443 (atyp=3), got atyp=%d host=%q port=%d", dnsName, gotAtyp, gotHost, gotPort)
	}
}

func TestSOCKS5ProxyAuthAndSecretRedaction(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"major":"1","minor":"30","gitVersion":"v1.30.4"}`))
	}))
	defer srv.Close()

	parsed, _ := url.Parse(srv.URL)
	proxyPass := "super-secret-socks5-pass-98765"
	proxyHost, proxyPort := startMockSOCKS5Server(t, mockSOCKS5Options{
		requireUser: "dbx-user",
		requirePass: proxyPass,
		targetAddr:  parsed.Host,
	})

	okClient, err := NewClient(EndpointConfig{
		ServerURL: "http://k8s-internal.example.local:8080",
		Proxy: &ProxyConfig{
			Type:     "socks5h",
			Host:     proxyHost,
			Port:     proxyPort,
			Username: "dbx-user",
			Password: proxyPass,
		},
		Timeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}
	var ver VersionInfo
	if apiErr := okClient.DoJSON(context.Background(), http.MethodGet, "/version", nil, nil, &ver); apiErr != nil {
		t.Fatalf("authenticated SOCKS5 request failed: %v", apiErr)
	}
	if ver.GitVersion != "v1.30.4" {
		t.Fatalf("unexpected version: %+v", ver)
	}

	badPass := "wrong-secret-socks5-pass-11223"
	badClient, err := NewClient(EndpointConfig{
		ServerURL: "http://k8s-internal.example.local:8080",
		Proxy: &ProxyConfig{
			Type:     "socks5",
			Host:     proxyHost,
			Port:     proxyPort,
			Username: "dbx-user",
			Password: badPass,
		},
		Timeout: 5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}
	_, apiErr := badClient.DoRaw(context.Background(), http.MethodGet, "/version", nil, "", nil, 1024)
	if apiErr == nil {
		t.Fatal("expected authentication failure for wrong SOCKS5 password")
	}
	if strings.Contains(apiErr.Error(), badPass) {
		t.Fatalf("SOCKS5 password leaked in error: %s", apiErr.Error())
	}

	basicEncoded := base64.StdEncoding.EncodeToString([]byte("dbx-user:" + proxyPass))
	if leaked := RedactAndTruncate("Proxy-Authorization: "+basicEncoded+" pass="+proxyPass, 80, okClient.AllSecrets()...); strings.Contains(leaked, proxyPass) || strings.Contains(leaked, basicEncoded) {
		t.Fatalf("proxy secret leaked after RedactAndTruncate: %q", leaked)
	}
}

func TestHTTPConnectProxyAndAuth(t *testing.T) {
	const dnsName = "k8s-http-proxy.example.local"
	tlsCert, certPEM := generateTestCert(t, dnsName)

	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"major":"1","minor":"30","gitVersion":"v1.30.5"}`))
	}))
	srv.TLS = &tls.Config{Certificates: []tls.Certificate{tlsCert}}
	srv.StartTLS()
	defer srv.Close()

	parsed, _ := url.Parse(srv.URL)
	proxyPass := "http-proxy-secret-556677"
	proxyHost, proxyPort := startMockHTTPConnectProxy(t, "proxy-user", proxyPass, parsed.Host)

	client, err := NewClient(EndpointConfig{
		ServerURL: "https://" + dnsName + ":6443",
		Proxy: &ProxyConfig{
			Type:     "http",
			Host:     proxyHost,
			Port:     proxyPort,
			Username: "proxy-user",
			Password: proxyPass,
		},
		CACertPEM:   certPEM,
		InsecureTLS: false,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}
	var ver VersionInfo
	if apiErr := client.DoJSON(context.Background(), http.MethodGet, "/version", nil, nil, &ver); apiErr != nil {
		t.Fatalf("HTTP CONNECT proxy request failed: %v", apiErr)
	}
	if ver.GitVersion != "v1.30.5" {
		t.Fatalf("unexpected version: %+v", ver)
	}
}

func TestWebSocketOverSOCKS5Proxy(t *testing.T) {
	const dnsName = "k8s-ws-proxy.example.local"
	tlsCert, certPEM := generateTestCert(t, dnsName)

	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, br, ok := acceptTestWS(w, r)
		if !ok {
			return
		}
		defer conn.Close()
		op, data, _, err := readServerWSFrame(br)
		if err != nil {
			return
		}
		_ = writeServerWSFrame(conn, op, data)
	}))
	srv.TLS = &tls.Config{Certificates: []tls.Certificate{tlsCert}}
	srv.StartTLS()
	defer srv.Close()

	parsed, _ := url.Parse(srv.URL)
	proxyHost, proxyPort := startMockSOCKS5Server(t, mockSOCKS5Options{
		targetAddr: parsed.Host,
	})

	client, err := NewClient(EndpointConfig{
		ServerURL: "https://" + dnsName + ":6443",
		Proxy: &ProxyConfig{
			Type: "socks5",
			Host: proxyHost,
			Port: proxyPort,
		},
		CACertPEM:   certPEM,
		InsecureTLS: false,
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}

	ws, apiErr := client.DialWebSocket(context.Background(), "/api/v1/namespaces/default/pods/demo/exec", nil, []string{"v4.channel.k8s.io"})
	if apiErr != nil {
		t.Fatalf("DialWebSocket over SOCKS5 failed: %v", apiErr)
	}
	defer ws.Close()

	if err := ws.WriteBinary([]byte{0x01, 'h', 'i'}); err != nil {
		t.Fatalf("WriteBinary failed: %v", err)
	}
	op, payload, err := ws.ReadMessage()
	if err != nil {
		t.Fatalf("ReadMessage failed: %v", err)
	}
	if op != WSOpBinary || string(payload) != "\x01hi" {
		t.Fatalf("unexpected echoed payload: op=%d data=%q", op, payload)
	}
}

func TestEndpointFingerprintIncludesProxy(t *testing.T) {
	base := EndpointConfig{
		ServerURL: "https://k8s-api.example.com:6443",
		AuthMode:  "token",
		Timeout:   15 * time.Second,
	}
	fpDirect := base.Fingerprint()

	p1 := base
	p1.Proxy = &ProxyConfig{Type: "socks5", Host: "127.0.0.1", Port: 1080}
	if p1.Fingerprint() == fpDirect {
		t.Fatal("expected proxy fingerprint to differ from direct fingerprint")
	}

	p2 := base
	p2.Proxy = &ProxyConfig{Type: "socks5", Host: "127.0.0.1", Port: 1081}
	if p2.Fingerprint() == p1.Fingerprint() {
		t.Fatal("expected different proxy ports to produce different fingerprints")
	}

	p3 := base
	p3.Proxy = &ProxyConfig{Type: "socks5", Host: "127.0.0.1", Port: 1080, Username: "u", Password: "secret"}
	if p3.Fingerprint() == p1.Fingerprint() {
		t.Fatal("expected different proxy credentials to produce different fingerprints")
	}
}
