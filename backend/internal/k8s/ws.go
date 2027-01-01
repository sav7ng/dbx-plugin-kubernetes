package k8s

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	wsGUID       = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	maxWSMessage = 1024 * 1024 // 1MB frame/message cap

	WSOpContinuation = 0x0
	WSOpText         = 0x1
	WSOpBinary       = 0x2
	WSOpClose        = 0x8
	WSOpPing         = 0x9
	WSOpPong         = 0xA
)

// WSConn is a minimal pure-Go RFC 6455 client connection supporting Kubernetes v4.channel.k8s.io.
type WSConn struct {
	conn        net.Conn
	br          *bufio.Reader
	writeMu     sync.Mutex
	readMu      sync.Mutex
	closed      bool
	closeMu     sync.Mutex
	Subprotocol string
}

// DialWebSocket establishes an RFC 6455 WebSocket connection reusing Client's TLS/SNI, tunnel, and auth settings.
func (c *Client) DialWebSocket(ctx context.Context, apiPath string, query url.Values, subprotocols []string) (*WSConn, *APIError) {
	u, err := url.Parse(c.buildURL(apiPath, query))
	if err != nil {
		return nil, NewError(ErrInvalidParams, "无效的 WebSocket URL")
	}

	host := u.Hostname()
	port := u.Port()
	if port == "" {
		if strings.EqualFold(u.Scheme, "https") {
			port = "443"
		} else {
			port = "80"
		}
	}

	targetAddr := net.JoinHostPort(host, port)
	dialContext := c.dialContext
	if dialContext == nil {
		dialer := &net.Dialer{Timeout: c.cfg.Timeout}
		dialContext = dialer.DialContext
	}
	tcpConn, err := dialContext(ctx, "tcp", targetAddr)
	if err != nil {
		return nil, NewError(ErrUpstream, "Kubernetes WebSocket 连接失败："+RedactAndTruncate(err.Error(), 320, c.secrets...))
	}

	var rawConn net.Conn = tcpConn
	if strings.EqualFold(u.Scheme, "https") {
		tlsCfg, tErr := buildTLSConfig(host, c.cfg)
		if tErr != nil {
			_ = tcpConn.Close()
			return nil, NewError(ErrUpstream, "初始化 WebSocket TLS 失败："+Redact(tErr.Error(), c.secrets...))
		}
		tlsConn := tls.Client(tcpConn, tlsCfg)
		if err := tlsConn.HandshakeContext(ctx); err != nil {
			_ = tcpConn.Close()
			return nil, NewError(ErrUpstream, "Kubernetes WebSocket TLS 握手失败："+RedactAndTruncate(err.Error(), 320, c.secrets...))
		}
		rawConn = tlsConn
	}

	keyBytes := make([]byte, 16)
	if _, err := rand.Read(keyBytes); err != nil {
		_ = rawConn.Close()
		return nil, NewError(ErrUpstream, "生成 WebSocket 握手密钥失败")
	}
	wsKey := base64.StdEncoding.EncodeToString(keyBytes)

	reqURI := u.RequestURI()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://"+u.Host+reqURI, nil)
	if err != nil {
		_ = rawConn.Close()
		return nil, NewError(ErrInvalidParams, "构造 WebSocket 升级请求失败")
	}
	req.Host = u.Host
	req.Header.Set("Upgrade", "websocket")
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Sec-WebSocket-Key", wsKey)
	req.Header.Set("Sec-WebSocket-Version", "13")
	if len(subprotocols) > 0 {
		req.Header.Set("Sec-WebSocket-Protocol", strings.Join(subprotocols, ", "))
	}
	c.attachAuth(req)

	if err := req.Write(rawConn); err != nil {
		_ = rawConn.Close()
		return nil, NewError(ErrUpstream, "发送 WebSocket 升级请求失败："+RedactAndTruncate(err.Error(), 240, c.secrets...))
	}

	br := bufio.NewReaderSize(rawConn, 16*1024)
	resp, err := http.ReadResponse(br, req)
	if err != nil {
		_ = rawConn.Close()
		return nil, NewError(ErrUpstream, "读取 WebSocket 升级响应失败："+RedactAndTruncate(err.Error(), 240, c.secrets...))
	}

	if resp.StatusCode != http.StatusSwitchingProtocols {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
		_ = rawConn.Close()
		return nil, c.mapHTTPError(resp.StatusCode, body)
	}

	expectedAccept := computeWSAccept(wsKey)
	if resp.Header.Get("Sec-WebSocket-Accept") != expectedAccept {
		_ = rawConn.Close()
		return nil, NewError(ErrUpstream, "WebSocket 握手校验失败（Sec-WebSocket-Accept 不匹配）")
	}

	return &WSConn{
		conn:        rawConn,
		br:          br,
		Subprotocol: resp.Header.Get("Sec-WebSocket-Protocol"),
	}, nil
}

func computeWSAccept(key string) string {
	h := sha1.New()
	_, _ = h.Write([]byte(key + wsGUID))
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

// WriteBinary sends a masked binary WebSocket frame.
func (w *WSConn) WriteBinary(payload []byte) error {
	return w.writeFrame(WSOpBinary, payload)
}

func (w *WSConn) writeFrame(opcode byte, payload []byte) error {
	w.writeMu.Lock()
	defer w.writeMu.Unlock()

	var header [14]byte
	header[0] = 0x80 | (opcode & 0x0F) // FIN=1
	n := len(payload)
	idx := 2
	if n < 126 {
		header[1] = 0x80 | byte(n) // MASK=1
	} else if n <= 65535 {
		header[1] = 0x80 | 126
		binary.BigEndian.PutUint16(header[2:4], uint16(n))
		idx = 4
	} else {
		header[1] = 0x80 | 127
		binary.BigEndian.PutUint64(header[2:10], uint64(n))
		idx = 10
	}

	var mask [4]byte
	if _, err := rand.Read(mask[:]); err != nil {
		return err
	}
	copy(header[idx:idx+4], mask[:])
	idx += 4

	masked := make([]byte, n)
	for i := 0; i < n; i++ {
		masked[i] = payload[i] ^ mask[i&3]
	}

	buf := make([]byte, 0, idx+n)
	buf = append(buf, header[:idx]...)
	buf = append(buf, masked...)
	_, err := w.conn.Write(buf)
	return err
}

// ReadMessage reads the next complete binary/text WebSocket message, handling control frames automatically.
func (w *WSConn) ReadMessage() (byte, []byte, error) {
	w.readMu.Lock()
	defer w.readMu.Unlock()

	var msgOpcode byte
	var msgBuf []byte

	for {
		var hdr [2]byte
		if _, err := io.ReadFull(w.br, hdr[:]); err != nil {
			return 0, nil, err
		}
		fin := (hdr[0] & 0x80) != 0
		opcode := hdr[0] & 0x0F
		masked := (hdr[1] & 0x80) != 0
		length := int64(hdr[1] & 0x7F)

		switch length {
		case 126:
			var ext [2]byte
			if _, err := io.ReadFull(w.br, ext[:]); err != nil {
				return 0, nil, err
			}
			length = int64(binary.BigEndian.Uint16(ext[:]))
		case 127:
			var ext [8]byte
			if _, err := io.ReadFull(w.br, ext[:]); err != nil {
				return 0, nil, err
			}
			length = int64(binary.BigEndian.Uint64(ext[:]))
		}
		if length < 0 || length > maxWSMessage {
			return 0, nil, fmt.Errorf("websocket frame too large: %d", length)
		}

		var mask [4]byte
		if masked {
			if _, err := io.ReadFull(w.br, mask[:]); err != nil {
				return 0, nil, err
			}
		}

		payload := make([]byte, length)
		if length > 0 {
			if _, err := io.ReadFull(w.br, payload); err != nil {
				return 0, nil, err
			}
			if masked {
				for i := range payload {
					payload[i] ^= mask[i&3]
				}
			}
		}

		switch opcode {
		case WSOpPing:
			_ = w.writeFrame(WSOpPong, payload)
			continue
		case WSOpPong:
			continue
		case WSOpClose:
			_ = w.writeFrame(WSOpClose, nil)
			return WSOpClose, payload, io.EOF
		case WSOpContinuation:
			if len(msgBuf)+len(payload) > maxWSMessage {
				return 0, nil, errors.New("websocket fragmented message exceeds limit")
			}
			msgBuf = append(msgBuf, payload...)
			if fin {
				return msgOpcode, msgBuf, nil
			}
		case WSOpText, WSOpBinary:
			if fin {
				return opcode, payload, nil
			}
			msgOpcode = opcode
			msgBuf = append(msgBuf[:0], payload...)
		default:
			continue
		}
	}
}

func (w *WSConn) Close() error {
	w.closeMu.Lock()
	if w.closed {
		w.closeMu.Unlock()
		return nil
	}
	w.closed = true
	w.closeMu.Unlock()
	_ = w.conn.SetWriteDeadline(time.Now().Add(200 * time.Millisecond))
	_ = w.writeFrame(WSOpClose, nil)
	return w.conn.Close()
}
