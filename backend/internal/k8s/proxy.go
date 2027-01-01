package k8s

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	socks5Version        = 0x05
	socks5AuthNone       = 0x00
	socks5AuthUserPass   = 0x02
	socks5AuthNoAccept   = 0xFF
	socks5UserPassVer    = 0x01
	socks5CmdConnect     = 0x01
	socks5AtypIPv4       = 0x01
	socks5AtypDomainName = 0x03
	socks5AtypIPv6       = 0x04
)

func normalizeProxyType(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "socks5", "socks5h":
		return "socks5", nil
	case "http":
		return "http", nil
	default:
		return "", fmt.Errorf("unsupported proxy type: %q", raw)
	}
}

func validateProxyConfig(p *ProxyConfig) error {
	if p == nil {
		return nil
	}
	pType, err := normalizeProxyType(p.Type)
	if err != nil {
		return err
	}
	if strings.TrimSpace(p.Host) == "" {
		return errors.New("proxy host is empty")
	}
	if p.Port < 1 || p.Port > 65535 {
		return fmt.Errorf("proxy port out of range: %d", p.Port)
	}
	if pType == "socks5" {
		if len(p.Username) > 255 || len(p.Password) > 255 {
			return errors.New("SOCKS5 proxy credentials exceed 255 bytes")
		}
	}
	return nil
}

func dialViaProxy(ctx context.Context, dialer *net.Dialer, proxy ProxyConfig, network, targetAddr string) (net.Conn, error) {
	if !strings.HasPrefix(network, "tcp") {
		return nil, fmt.Errorf("proxy transport only supports TCP, got %q", network)
	}
	pType, err := normalizeProxyType(proxy.Type)
	if err != nil {
		return nil, err
	}
	if err := validateProxyConfig(&proxy); err != nil {
		return nil, err
	}
	switch pType {
	case "socks5":
		return dialSOCKS5(ctx, dialer, proxy, targetAddr)
	case "http":
		return dialHTTPConnect(ctx, dialer, proxy, targetAddr)
	default:
		return nil, fmt.Errorf("unsupported proxy type: %q", proxy.Type)
	}
}

func withHandshakeDeadline(ctx context.Context, conn net.Conn) func() {
	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}
	done := make(chan struct{})
	watcherDone := make(chan struct{})
	go func() {
		defer close(watcherDone)
		select {
		case <-ctx.Done():
			_ = conn.SetDeadline(time.Now())
		case <-done:
		}
	}()
	return func() {
		close(done)
		<-watcherDone
		_ = conn.SetDeadline(time.Time{})
	}
}

func dialSOCKS5(ctx context.Context, dialer *net.Dialer, proxy ProxyConfig, targetAddr string) (net.Conn, error) {
	targetHost, targetPortStr, err := net.SplitHostPort(targetAddr)
	if err != nil {
		return nil, fmt.Errorf("invalid target address %q: %w", targetAddr, err)
	}
	targetPort, err := strconv.Atoi(targetPortStr)
	if err != nil || targetPort < 1 || targetPort > 65535 {
		return nil, fmt.Errorf("invalid target port %q", targetPortStr)
	}

	proxyAddr := net.JoinHostPort(strings.TrimSpace(proxy.Host), strconv.Itoa(proxy.Port))
	conn, err := dialer.DialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return nil, fmt.Errorf("SOCKS5 proxy dial failed: %w", err)
	}

	success := false
	defer func() {
		if !success {
			_ = conn.Close()
		}
	}()

	stopDeadline := withHandshakeDeadline(ctx, conn)
	defer func() {
		stopDeadline()
	}()

	hasAuth := proxy.Username != "" || proxy.Password != ""
	var greeting []byte
	if hasAuth {
		greeting = []byte{socks5Version, 0x02, socks5AuthNone, socks5AuthUserPass}
	} else {
		greeting = []byte{socks5Version, 0x01, socks5AuthNone}
	}
	if _, err := conn.Write(greeting); err != nil {
		return nil, fmt.Errorf("SOCKS5 greeting write failed: %w", err)
	}

	var methodResp [2]byte
	if _, err := io.ReadFull(conn, methodResp[:]); err != nil {
		return nil, fmt.Errorf("SOCKS5 greeting read failed: %w", err)
	}
	if methodResp[0] != socks5Version {
		return nil, fmt.Errorf("SOCKS5 unexpected protocol version: %d", methodResp[0])
	}

	switch methodResp[1] {
	case socks5AuthNone:
		// No authentication required.
	case socks5AuthUserPass:
		if !hasAuth {
			return nil, errors.New("SOCKS5 proxy requires username/password authentication")
		}
		authReq := make([]byte, 0, 3+len(proxy.Username)+len(proxy.Password))
		authReq = append(authReq, socks5UserPassVer, byte(len(proxy.Username)))
		authReq = append(authReq, proxy.Username...)
		authReq = append(authReq, byte(len(proxy.Password)))
		authReq = append(authReq, proxy.Password...)
		if _, err := conn.Write(authReq); err != nil {
			return nil, fmt.Errorf("SOCKS5 auth write failed: %w", err)
		}
		var authResp [2]byte
		if _, err := io.ReadFull(conn, authResp[:]); err != nil {
			return nil, fmt.Errorf("SOCKS5 auth read failed: %w", err)
		}
		if authResp[0] != socks5UserPassVer || authResp[1] != 0x00 {
			return nil, errors.New("SOCKS5 username/password authentication failed")
		}
	case socks5AuthNoAccept:
		return nil, errors.New("SOCKS5 proxy rejected authentication methods")
	default:
		return nil, fmt.Errorf("SOCKS5 proxy selected unsupported auth method: %d", methodResp[1])
	}

	req := make([]byte, 0, 4+len(targetHost)+2)
	req = append(req, socks5Version, socks5CmdConnect, 0x00)
	if ip := net.ParseIP(targetHost); ip != nil {
		if ip4 := ip.To4(); ip4 != nil {
			req = append(req, socks5AtypIPv4)
			req = append(req, ip4...)
		} else {
			req = append(req, socks5AtypIPv6)
			req = append(req, ip.To16()...)
		}
	} else {
		if len(targetHost) == 0 || len(targetHost) > 255 {
			return nil, fmt.Errorf("SOCKS5 target hostname length invalid: %d", len(targetHost))
		}
		req = append(req, socks5AtypDomainName, byte(len(targetHost)))
		req = append(req, targetHost...)
	}
	var portBytes [2]byte
	binary.BigEndian.PutUint16(portBytes[:], uint16(targetPort))
	req = append(req, portBytes[:]...)

	if _, err := conn.Write(req); err != nil {
		return nil, fmt.Errorf("SOCKS5 CONNECT write failed: %w", err)
	}

	var replyHdr [4]byte
	if _, err := io.ReadFull(conn, replyHdr[:]); err != nil {
		return nil, fmt.Errorf("SOCKS5 CONNECT reply read failed: %w", err)
	}
	if replyHdr[0] != socks5Version {
		return nil, fmt.Errorf("SOCKS5 unexpected reply version: %d", replyHdr[0])
	}
	if replyHdr[1] != 0x00 {
		return nil, fmt.Errorf("SOCKS5 CONNECT failed: %s", socks5ReplyMessage(replyHdr[1]))
	}

	var drainLen int
	switch replyHdr[3] {
	case socks5AtypIPv4:
		drainLen = 4 + 2
	case socks5AtypIPv6:
		drainLen = 16 + 2
	case socks5AtypDomainName:
		var lenBuf [1]byte
		if _, err := io.ReadFull(conn, lenBuf[:]); err != nil {
			return nil, fmt.Errorf("SOCKS5 bound domain length read failed: %w", err)
		}
		drainLen = int(lenBuf[0]) + 2
	default:
		return nil, fmt.Errorf("SOCKS5 unknown bound address type: %d", replyHdr[3])
	}
	if _, err := io.CopyN(io.Discard, conn, int64(drainLen)); err != nil {
		return nil, fmt.Errorf("SOCKS5 bound address read failed: %w", err)
	}

	success = true
	return conn, nil
}

func socks5ReplyMessage(code byte) string {
	switch code {
	case 0x01:
		return "general SOCKS server failure"
	case 0x02:
		return "connection not allowed by ruleset"
	case 0x03:
		return "network unreachable"
	case 0x04:
		return "host unreachable"
	case 0x05:
		return "connection refused"
	case 0x06:
		return "TTL expired"
	case 0x07:
		return "command not supported"
	case 0x08:
		return "address type not supported"
	default:
		return fmt.Sprintf("reply code 0x%02x", code)
	}
}

type bufferedConn struct {
	net.Conn
	r *bufio.Reader
}

func (b *bufferedConn) Read(p []byte) (int, error) {
	return b.r.Read(p)
}

func dialHTTPConnect(ctx context.Context, dialer *net.Dialer, proxy ProxyConfig, targetAddr string) (net.Conn, error) {
	if strings.ContainsAny(targetAddr, "\r\n") {
		return nil, errors.New("invalid target address for HTTP CONNECT")
	}
	if _, _, err := net.SplitHostPort(targetAddr); err != nil {
		return nil, fmt.Errorf("invalid target address %q: %w", targetAddr, err)
	}

	proxyAddr := net.JoinHostPort(strings.TrimSpace(proxy.Host), strconv.Itoa(proxy.Port))
	conn, err := dialer.DialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return nil, fmt.Errorf("HTTP proxy dial failed: %w", err)
	}

	success := false
	defer func() {
		if !success {
			_ = conn.Close()
		}
	}()

	stopDeadline := withHandshakeDeadline(ctx, conn)
	defer func() {
		stopDeadline()
	}()

	var sb strings.Builder
	sb.WriteString("CONNECT ")
	sb.WriteString(targetAddr)
	sb.WriteString(" HTTP/1.1\r\nHost: ")
	sb.WriteString(targetAddr)
	sb.WriteString("\r\n")
	if proxy.Username != "" || proxy.Password != "" {
		cred := base64.StdEncoding.EncodeToString([]byte(proxy.Username + ":" + proxy.Password))
		sb.WriteString("Proxy-Authorization: Basic ")
		sb.WriteString(cred)
		sb.WriteString("\r\n")
	}
	sb.WriteString("\r\n")

	if _, err := io.WriteString(conn, sb.String()); err != nil {
		return nil, fmt.Errorf("HTTP CONNECT write failed: %w", err)
	}

	br := bufio.NewReader(conn)
	resp, err := http.ReadResponse(br, &http.Request{Method: http.MethodConnect})
	if err != nil {
		return nil, fmt.Errorf("HTTP CONNECT response read failed: %w", err)
	}
	_ = resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP CONNECT failed with status %s", resp.Status)
	}

	success = true
	if br.Buffered() > 0 {
		return &bufferedConn{Conn: conn, r: br}, nil
	}
	return conn, nil
}
