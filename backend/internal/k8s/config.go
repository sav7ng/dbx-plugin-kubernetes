package k8s

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	DefaultPort    = 6443
	DefaultTimeout = 15 * time.Second
	MinTimeout     = 5 * time.Second
	MaxTimeout     = 120 * time.Second
	MaxSegmentLen  = 253
	DefaultLimit   = 200
	MaxLimit       = 500
	MaxPodLogBytes = 512 * 1024
)

type ProxyConfig struct {
	Type     string `json:"type"` // "socks5" (or "socks5h"), "http"
	Host     string `json:"host"`
	Port     int    `json:"port"`
	Username string `json:"username,omitempty"`
	Password string `json:"password,omitempty"`
}

type EndpointConfig struct {
	ServerURL        string
	TunnelHost       string
	TunnelPort       int
	Proxy            *ProxyConfig
	AuthMode         string // "kubeconfig" | "token" | "client_cert" | "basic" | "anonymous"
	ContextName      string
	DefaultNamespace string
	BearerToken      string
	Username         string
	Password         string
	ClientCertPEM    []byte
	ClientKeyPEM     []byte
	CACertPEM        []byte
	InsecureTLS      bool
	Timeout          time.Duration
	RawKubeconfig    string
}

func ClampTimeout(secs int) time.Duration {
	if secs <= 0 {
		return DefaultTimeout
	}
	d := time.Duration(secs) * time.Second
	if d < MinTimeout {
		return MinTimeout
	}
	if d > MaxTimeout {
		return MaxTimeout
	}
	return d
}

func ClampLimit(limit int) int {
	if limit <= 0 {
		return DefaultLimit
	}
	if limit > MaxLimit {
		return MaxLimit
	}
	return limit
}

// BuildServerURL normalizes scheme/host/port into an absolute base API server URL without trailing slash.
func BuildServerURL(scheme, rawHost string, port int) (string, *APIError) {
	h := strings.TrimSpace(rawHost)
	if h == "" {
		return "", NewError(ErrInvalidParams, "API Server 地址不能为空")
	}
	if strings.Contains(h, "://") {
		parsed, err := url.Parse(h)
		if err != nil || parsed.Host == "" {
			return "", NewError(ErrInvalidParams, "API Server URL 格式无效")
		}
		if parsed.Scheme != "http" && parsed.Scheme != "https" {
			return "", NewError(ErrInvalidParams, "仅支持 https 或 http 协议")
		}
		parsed.RawQuery = ""
		parsed.Fragment = ""
		return strings.TrimRight(parsed.String(), "/"), nil
	}
	sch := strings.ToLower(strings.TrimSpace(scheme))
	if sch == "" {
		sch = "https"
	}
	if sch != "http" && sch != "https" {
		return "", NewError(ErrInvalidParams, "仅支持 https 或 http 协议")
	}
	if port <= 0 {
		if sch == "http" {
			port = 80
		} else {
			port = DefaultPort
		}
	}
	if port > 65535 {
		return "", NewError(ErrInvalidParams, "端口超出有效范围（1-65535）")
	}
	h = strings.TrimRight(h, "/")
	if strings.Contains(h, ":") && !strings.HasPrefix(h, "[") {
		// Host already includes port (or bare IPv6 without brackets).
		if strings.Count(h, ":") == 1 {
			return sch + "://" + h, nil
		}
		return sch + "://[" + h + "]:" + strconv.Itoa(port), nil
	}
	return fmt.Sprintf("%s://%s:%d", sch, h, port), nil
}

// EncodeSegment validates and escapes a Kubernetes namespace, resource name, or container name.
func EncodeSegment(value string) (string, *APIError) {
	if value == "" {
		return "", NewError(ErrInvalidParams, "资源名称或命名空间不能为空")
	}
	if len(value) > MaxSegmentLen {
		return "", NewError(ErrInvalidParams, "资源名称或命名空间长度超过 253 字符")
	}
	if value == "." || value == ".." {
		return "", NewError(ErrInvalidParams, "资源路径段不能为 . 或 ..")
	}
	for i := 0; i < len(value); i++ {
		c := value[i]
		if c < 0x20 || c == 0x7f || c == '/' || c == '\\' || c == '%' || c == '?' || c == '#' {
			return "", NewError(ErrInvalidParams, "资源名称或命名空间包含非法字符")
		}
	}
	return url.PathEscape(value), nil
}

// DecodePEMOrBase64 accepts either raw PEM bytes or base64-encoded PEM text.
func DecodePEMOrBase64(raw string) ([]byte, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	if strings.Contains(trimmed, "-----BEGIN ") {
		return []byte(trimmed), nil
	}
	// Strip whitespace inside multi-line base64 payloads.
	compact := strings.Map(func(r rune) rune {
		if r == ' ' || r == '\t' || r == '\r' || r == '\n' {
			return -1
		}
		return r
	}, trimmed)
	decoded, err := base64.StdEncoding.DecodeString(compact)
	if err != nil {
		return nil, fmt.Errorf("invalid base64/PEM certificate material: %w", err)
	}
	return decoded, nil
}

// AllSecrets returns every sensitive string associated with this endpoint for redaction.
func (c EndpointConfig) AllSecrets() []string {
	out := make([]string, 0, 8)
	add := func(s string) {
		if trimmed := strings.TrimSpace(s); len(trimmed) >= 4 {
			out = append(out, trimmed)
		}
	}
	add(c.BearerToken)
	add(c.Password)
	add(string(c.ClientKeyPEM))
	add(c.RawKubeconfig)
	if c.Username != "" && c.Password != "" {
		add(base64.StdEncoding.EncodeToString([]byte(c.Username + ":" + c.Password)))
	}
	if c.Proxy != nil {
		add(c.Proxy.Password)
		if c.Proxy.Username != "" && c.Proxy.Password != "" {
			add(base64.StdEncoding.EncodeToString([]byte(c.Proxy.Username + ":" + c.Proxy.Password)))
		}
	}
	return out
}

// Fingerprint computes a non-reversible cache key for MCP session pooling.
func (c EndpointConfig) Fingerprint() string {
	h := sha256.New()
	proxyType, proxyHost, proxyPort, proxyUser, proxyPass := "", "", "0", "", ""
	if c.Proxy != nil {
		proxyType = c.Proxy.Type
		proxyHost = c.Proxy.Host
		proxyPort = strconv.Itoa(c.Proxy.Port)
		proxyUser = c.Proxy.Username
		proxyPass = c.Proxy.Password
	}
	parts := []string{
		c.ServerURL,
		c.TunnelHost,
		strconv.Itoa(c.TunnelPort),
		proxyType,
		proxyHost,
		proxyPort,
		proxyUser,
		proxyPass,
		c.AuthMode,
		c.ContextName,
		c.DefaultNamespace,
		c.BearerToken,
		c.Username,
		c.Password,
		string(c.ClientCertPEM),
		string(c.ClientKeyPEM),
		string(c.CACertPEM),
		strconv.FormatBool(c.InsecureTLS),
		strconv.FormatInt(int64(c.Timeout), 10),
	}
	for _, p := range parts {
		h.Write([]byte(p))
		h.Write([]byte{0})
	}
	return hex.EncodeToString(h.Sum(nil))
}
