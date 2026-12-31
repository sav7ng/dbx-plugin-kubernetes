package k8s

import (
	"bufio"
	"context"
	"encoding/binary"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func acceptTestWS(w http.ResponseWriter, r *http.Request) (netConn io.ReadWriteCloser, br *bufio.Reader, ok bool) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		w.WriteHeader(http.StatusBadRequest)
		return nil, nil, false
	}
	hj, canHijack := w.(http.Hijacker)
	if !canHijack {
		w.WriteHeader(http.StatusInternalServerError)
		return nil, nil, false
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		return nil, nil, false
	}
	accept := computeWSAccept(r.Header.Get("Sec-WebSocket-Key"))
	proto := r.Header.Get("Sec-WebSocket-Protocol")
	resp := "HTTP/1.1 101 Switching Protocols\r\n" +
		"Upgrade: websocket\r\n" +
		"Connection: Upgrade\r\n" +
		"Sec-WebSocket-Accept: " + accept + "\r\n"
	if proto != "" {
		resp += "Sec-WebSocket-Protocol: " + proto + "\r\n"
	}
	resp += "\r\n"
	_, _ = rw.WriteString(resp)
	_ = rw.Flush()
	return conn, rw.Reader, true
}

func readServerWSFrame(r *bufio.Reader) (byte, []byte, bool, error) {
	var hdr [2]byte
	if _, err := io.ReadFull(r, hdr[:]); err != nil {
		return 0, nil, false, err
	}
	op := hdr[0] & 0x0F
	masked := (hdr[1] & 0x80) != 0
	length := int(hdr[1] & 0x7F)
	if length == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(r, ext[:]); err != nil {
			return 0, nil, masked, err
		}
		length = int(binary.BigEndian.Uint16(ext[:]))
	}
	var mask [4]byte
	if masked {
		if _, err := io.ReadFull(r, mask[:]); err != nil {
			return 0, nil, masked, err
		}
	}
	payload := make([]byte, length)
	if _, err := io.ReadFull(r, payload); err != nil {
		return 0, nil, masked, err
	}
	if masked {
		for i := range payload {
			payload[i] ^= mask[i&3]
		}
	}
	return op, payload, masked, nil
}

func writeServerWSFrame(w io.Writer, op byte, payload []byte) error {
	hdr := []byte{0x80 | op, byte(len(payload))}
	if _, err := w.Write(hdr); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

func TestWebSocketHandshakeMaskingAndPingPong(t *testing.T) {
	var clientMasked bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, br, ok := acceptTestWS(w, r)
		if !ok {
			return
		}
		defer conn.Close()
		// Send ping first; loop to handle both pong and binary frame in either order.
		_ = writeServerWSFrame(conn, WSOpPing, []byte("ping"))
		gotPong := false
		gotBin := false
		for !gotPong || !gotBin {
			op, data, m, err := readServerWSFrame(br)
			if err != nil {
				return
			}
			if op == WSOpPong && string(data) == "ping" && m {
				gotPong = true
			} else if op == WSOpBinary {
				clientMasked = m
				_ = writeServerWSFrame(conn, WSOpBinary, data)
				gotBin = true
			}
		}
	}))
	defer srv.Close()

	client, err := NewClient(EndpointConfig{ServerURL: srv.URL, BearerToken: "ws-secret-token", Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	ws, apiErr := client.DialWebSocket(context.Background(), "/api/v1/namespaces/default/pods/demo/exec", nil, []string{"v4.channel.k8s.io"})
	if apiErr != nil {
		t.Fatalf("DialWebSocket failed: %v", apiErr)
	}
	defer ws.Close()

	if err := ws.WriteBinary([]byte{0x00, 'o', 'k'}); err != nil {
		t.Fatalf("WriteBinary failed: %v", err)
	}
	op, payload, err := ws.ReadMessage()
	if err != nil {
		t.Fatalf("ReadMessage failed: %v", err)
	}
	if op != WSOpBinary || string(payload) != "\x00ok" {
		t.Fatalf("unexpected echoed payload: op=%d data=%q", op, payload)
	}
	if !clientMasked {
		t.Fatal("RFC 6455 requires client frames to be masked")
	}
}

func TestWebSocketNon101RedactsSecret(t *testing.T) {
	token := "ws-leak-guard-token-99999"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"kind":"Status","message":"rejected ` + token + `","code":401}`))
	}))
	defer srv.Close()

	client, _ := NewClient(EndpointConfig{ServerURL: srv.URL, BearerToken: token, Timeout: 5 * time.Second})
	_, apiErr := client.DialWebSocket(context.Background(), "/api/v1/namespaces/default/pods/demo/exec", nil, []string{"v4.channel.k8s.io"})
	if apiErr == nil || apiErr.Code != ErrAuth {
		t.Fatalf("expected ErrAuth, got %+v", apiErr)
	}
	if strings.Contains(apiErr.Error(), token) {
		t.Fatalf("secret leaked in WS error: %s", apiErr.Error())
	}
}
