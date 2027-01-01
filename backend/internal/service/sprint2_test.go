package service

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func testAcceptWS(w http.ResponseWriter, r *http.Request) (net.Conn, io.Reader, bool) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		w.WriteHeader(http.StatusBadRequest)
		return nil, nil, false
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		return nil, nil, false
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		return nil, nil, false
	}
	h := sha1.New()
	_, _ = h.Write([]byte(r.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	accept := base64.StdEncoding.EncodeToString(h.Sum(nil))
	resp := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\nSec-WebSocket-Protocol: " + r.Header.Get("Sec-WebSocket-Protocol") + "\r\n\r\n"
	_, _ = rw.WriteString(resp)
	_ = rw.Flush()
	return conn, rw.Reader, true
}

func readWSBin(r io.Reader) ([]byte, error) {
	var hdr [2]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return nil, err
	}
	masked := (hdr[1] & 0x80) != 0
	length := int(hdr[1] & 0x7F)
	if length == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(r, ext[:]); err != nil {
			return nil, err
		}
		length = int(binary.BigEndian.Uint16(ext[:]))
	}
	var mask [4]byte
	if masked {
		if _, err := io.ReadFull(r, mask[:]); err != nil {
			return nil, err
		}
	}
	buf := make([]byte, length)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	if masked {
		for i := range buf {
			buf[i] ^= mask[i&3]
		}
	}
	return buf, nil
}

func writeWSBin(w io.Writer, data []byte) error {
	var hdr []byte
	if len(data) < 126 {
		hdr = []byte{0x82, byte(len(data))}
	} else {
		hdr = []byte{0x82, 126, byte(len(data) >> 8), byte(len(data))}
	}
	if _, err := w.Write(hdr); err != nil {
		return err
	}
	_, err := w.Write(data)
	return err
}

func TestExecInteractiveAndCommandRedaction(t *testing.T) {
	secret := "exec-super-secret-token-778899"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, rdr, ok := testAcceptWS(w, r)
		if !ok {
			return
		}
		defer conn.Close()
		if r.URL.Query().Get("stdin") == "false" {
			_ = writeWSBin(conn, append([]byte{execChanStdout}, []byte("hello "+secret+"\n")...))
			_ = writeWSBin(conn, append([]byte{execChanError}, []byte(`{"status":"Success"}`)...))
			return
		}
		// Interactive echo.
		_ = writeWSBin(conn, append([]byte{execChanStdout}, []byte("$ ")...))
		for {
			msg, err := readWSBin(rdr)
			if err != nil {
				return
			}
			if len(msg) > 0 && msg[0] == execChanStdin {
				_ = writeWSBin(conn, append([]byte{execChanStdout}, msg[1:]...))
			}
		}
	}))
	defer srv.Close()

	client, err := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, BearerToken: secret, Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	svc := New(client)
	defer svc.Close()

	cmdRes, cErr := svc.ExecPodCommand(context.Background(), "prod", "api-0", "app", []string{"env"}, 10)
	if cErr != nil {
		t.Fatalf("ExecPodCommand failed: %v", cErr)
	}
	if strings.Contains(cmdRes.Stdout, secret) || !strings.Contains(cmdRes.Stdout, "hello") {
		t.Fatalf("unexpected/unredacted ExecPodCommand stdout: %q", cmdRes.Stdout)
	}

	sess, sErr := svc.StartExecSession(context.Background(), ExecStartInput{
		Namespace: "prod",
		Pod:       "api-0",
		Command:   []string{"/bin/sh"},
		Cols:      80,
		Rows:      24,
	}, nil)
	if sErr != nil {
		t.Fatalf("StartExecSession failed: %v", sErr)
	}
	if wErr := svc.WriteExecInput(sess.SessionID, "whoami\n"); wErr != nil {
		t.Fatalf("WriteExecInput failed: %v", wErr)
	}
	time.Sleep(80 * time.Millisecond)
	polled, _ := svc.PollExecOutput(sess.SessionID, 0)
	joined := ""
	for _, ch := range polled.Chunks {
		joined += ch.Data
	}
	if !strings.Contains(joined, "whoami") {
		t.Fatalf("expected interactive echo, got %q", joined)
	}
	svc.CloseExecSession(sess.SessionID)
}

func TestPortForwardLoopbackAndFallback(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, rdr, ok := testAcceptWS(w, r)
		if !ok {
			return
		}
		defer conn.Close()
		// Send Kubernetes 2-byte little-endian port header on data channel 0 and error channel 1.
		_ = writeWSBin(conn, []byte{0, 0x50, 0x00})
		_ = writeWSBin(conn, []byte{1, 0x50, 0x00})
		for {
			msg, err := readWSBin(rdr)
			if err != nil {
				return
			}
			if len(msg) > 1 && msg[0] == 0 {
				_ = writeWSBin(conn, append([]byte{0}, []byte("echo:"+string(msg[1:]))...))
			}
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)
	defer svc.Close()

	info, err := svc.StartPortForward(context.Background(), PortForwardInput{
		Namespace:  "default",
		Pod:        "web-0",
		RemotePort: 80,
		LocalPort:  0,
	})
	if err != nil {
		t.Fatalf("StartPortForward failed: %v", err)
	}
	if !strings.HasPrefix(info.LocalAddress, "127.0.0.1:") {
		t.Fatalf("port-forward MUST bind 127.0.0.1 only, got %s", info.LocalAddress)
	}

	c, dErr := net.DialTimeout("tcp", info.LocalAddress, 2*time.Second)
	if dErr != nil {
		t.Fatalf("dial loopback forward failed: %v", dErr)
	}
	_, _ = c.Write([]byte("ping"))
	buf := make([]byte, 32)
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	n, _ := c.Read(buf)
	if string(buf[:n]) != "echo:ping" {
		_ = c.Close()
		t.Fatalf("expected echo:ping through tunnel, got %q", string(buf[:n]))
	}
	// StopPortForward MUST immediately close already-established tunnels.
	if stopErr := svc.StopPortForward(info.ID); stopErr != nil {
		_ = c.Close()
		t.Fatalf("StopPortForward failed: %v", stopErr)
	}
	_ = c.SetReadDeadline(time.Now().Add(1 * time.Second))
	if rn, rErr := c.Read(buf); rErr == nil || rn > 0 {
		_ = c.Close()
		t.Fatalf("expected established port-forward tunnel to close after StopPortForward, got n=%d err=%v", rn, rErr)
	}
	_ = c.Close()

	// Verify K8s < 1.30 non-101 fallback guidance.
	oldSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"kind":"Status","message":"Upgrade request required","code":400}`))
	}))
	defer oldSrv.Close()
	oldClient, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: oldSrv.URL, Timeout: 5 * time.Second})
	oldSvc := New(oldClient)
	_, fbErr := oldSvc.StartPortForward(context.Background(), PortForwardInput{Namespace: "prod", Pod: "api-0", RemotePort: 8080, LocalPort: 18080})
	if fbErr == nil || !strings.Contains(fbErr.Detail, "kubectl port-forward") {
		t.Fatalf("expected kubectl port-forward fallback guidance, got %+v", fbErr)
	}
}

func TestPortForwardStopAllOnServiceClose(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, rdr, ok := testAcceptWS(w, r)
		if !ok {
			return
		}
		defer conn.Close()
		_ = writeWSBin(conn, []byte{0, 0x50, 0x00})
		_ = writeWSBin(conn, []byte{1, 0x50, 0x00})
		for {
			msg, err := readWSBin(rdr)
			if err != nil {
				return
			}
			if len(msg) > 1 && msg[0] == 0 {
				_ = writeWSBin(conn, append([]byte{0}, []byte("echo:"+string(msg[1:]))...))
			}
		}
	}))
	defer srv.Close()

	client, err := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	svc := New(client)

	info, pfErr := svc.StartPortForward(context.Background(), PortForwardInput{
		Namespace:  "default",
		Pod:        "web-0",
		RemotePort: 80,
		LocalPort:  0,
	})
	if pfErr != nil {
		t.Fatalf("StartPortForward failed: %v", pfErr)
	}

	c, dErr := net.DialTimeout("tcp", info.LocalAddress, 2*time.Second)
	if dErr != nil {
		svc.Close()
		t.Fatalf("dial loopback forward failed: %v", dErr)
	}
	defer c.Close()

	_, _ = c.Write([]byte("ping"))
	buf := make([]byte, 32)
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	n, _ := c.Read(buf)
	if string(buf[:n]) != "echo:ping" {
		svc.Close()
		t.Fatalf("expected echo:ping through tunnel, got %q", string(buf[:n]))
	}

	// Simulate connection/disconnect path via Service.Close().
	svc.Close()

	_ = c.SetReadDeadline(time.Now().Add(1 * time.Second))
	if rn, rErr := c.Read(buf); rErr == nil || rn > 0 {
		t.Fatalf("expected established port-forward tunnel to close after Service.Close, got n=%d err=%v", rn, rErr)
	}
	if active := svc.ListPortForwards(); len(active) != 0 {
		t.Fatalf("expected 0 active port-forwards after Service.Close, got %d", len(active))
	}
	if dialAfter, errAfter := net.DialTimeout("tcp", info.LocalAddress, 500*time.Millisecond); errAfter == nil {
		_ = dialAfter.Close()
		t.Fatalf("expected loopback listener %s to be closed after Service.Close", info.LocalAddress)
	}
}

func encodeHelmSecretData(t *testing.T, rel helmStorageRelease) string {
	t.Helper()
	raw, _ := json.Marshal(rel)
	var gz bytes.Buffer
	zw := gzip.NewWriter(&gz)
	_, _ = zw.Write(raw)
	_ = zw.Close()
	inner := base64.StdEncoding.EncodeToString(gz.Bytes())
	return base64.StdEncoding.EncodeToString([]byte(inner))
}

func TestCRDsAndHelmReleaseRedaction(t *testing.T) {
	var rel helmStorageRelease
	rel.Name = "payments"
	rel.Namespace = "prod"
	rel.Version = 2
	rel.Info.Status = "deployed"
	rel.Info.Notes = "Visit https://payments.example.com"
	rel.Chart.Metadata.Name = "payments-chart"
	rel.Chart.Metadata.Version = "1.4.0"
	rel.Chart.Metadata.AppVersion = "2.1.0"
	rel.Config = map[string]any{
		"replicaCount": 3,
		"db": map[string]any{
			"host":     "db.internal",
			"password": "ultra-secret-db-password",
		},
		"apiToken": "top-secret-token",
	}
	rel.Manifest = "---\napiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: payments\n  namespace: prod\n---\napiVersion: v1\nkind: Secret\nmetadata:\n  name: payments-secret\n  namespace: prod\ndata:\n  key: c3VwZXItc2VjcmV0\n"
	encoded := encodeHelmSecretData(t, rel)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apis/apiextensions.k8s.io/v1/customresourcedefinitions":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"certificates.cert-manager.io"},"spec":{"group":"cert-manager.io","scope":"Namespaced","names":{"kind":"Certificate","plural":"certificates"},"versions":[{"name":"v1","served":true,"storage":true}]}}]}`))
		case "/apis/cert-manager.io/v1/namespaces/prod/certificates":
			_, _ = w.Write([]byte(`{"items":[{"apiVersion":"cert-manager.io/v1","kind":"Certificate","metadata":{"name":"app-tls","namespace":"prod"},"status":{"conditions":[{"type":"Ready","status":"True"}]}}]}`))
		case "/api/v1/namespaces/prod/secrets":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"sh.helm.release.v1.payments.v2","namespace":"prod"},"type":"helm.sh/release.v1","data":{"release":"` + encoded + `"}}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	crds, err := svc.ListCRDs(context.Background(), "")
	if err != nil || len(crds) != 1 || crds[0].Kind != "Certificate" {
		t.Fatalf("unexpected CRDs: %+v err=%v", crds, err)
	}
	crs, err := svc.ListCustomResources(context.Background(), "cert-manager.io", "v1", "certificates", "prod", "", 50)
	if err != nil || len(crs) != 1 || crs[0].StatusSummary != "Ready=True" {
		t.Fatalf("unexpected CRs: %+v err=%v", crs, err)
	}

	rels, err := svc.ListHelmReleases(context.Background(), "prod", "")
	if err != nil || len(rels) != 1 || rels[0].Chart != "payments-chart" {
		t.Fatalf("unexpected Helm list: %+v err=%v", rels, err)
	}

	detail, err := svc.GetHelmRelease(context.Background(), "prod", "payments")
	if err != nil {
		t.Fatalf("GetHelmRelease failed: %v", err)
	}
	if strings.Contains(detail.ValuesYAML, "ultra-secret-db-password") || strings.Contains(detail.ValuesYAML, "top-secret-token") {
		t.Fatalf("sensitive Helm values leaked: %s", detail.ValuesYAML)
	}
	if !strings.Contains(detail.ValuesYAML, "<REDACTED>") || len(detail.Resources) != 2 {
		t.Fatalf("expected redacted values and 2 resource refs, got %+v", detail)
	}
}
