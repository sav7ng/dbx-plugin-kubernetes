package k8s

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
)

const (
	maxRedirects     = 10
	maxResponseBytes = 16 * 1024 * 1024
)

type Client struct {
	cfg         EndpointConfig
	baseURL     *url.URL
	http        *http.Client
	dialContext func(context.Context, string, string) (net.Conn, error)
	secrets     []string
}

func buildDialContext(cfg EndpointConfig) (func(context.Context, string, string) (net.Conn, error), error) {
	dialer := &net.Dialer{Timeout: cfg.Timeout}
	if cfg.Proxy != nil {
		if err := validateProxyConfig(cfg.Proxy); err != nil {
			return nil, err
		}
		proxyCfg := *cfg.Proxy
		return func(ctx context.Context, network, addr string) (net.Conn, error) {
			return dialViaProxy(ctx, dialer, proxyCfg, network, addr)
		}, nil
	}
	if strings.TrimSpace(cfg.TunnelHost) != "" && cfg.TunnelPort > 0 {
		tunnelAddr := net.JoinHostPort(strings.TrimSpace(cfg.TunnelHost), strconv.Itoa(cfg.TunnelPort))
		return func(ctx context.Context, network, _ string) (net.Conn, error) {
			return dialer.DialContext(ctx, network, tunnelAddr)
		}, nil
	}
	return dialer.DialContext, nil
}

func NewClient(cfg EndpointConfig) (*Client, error) {
	if cfg.Timeout <= 0 {
		cfg.Timeout = DefaultTimeout
	}
	parsedBase, err := url.Parse(strings.TrimRight(cfg.ServerURL, "/"))
	if err != nil || parsedBase.Scheme == "" || parsedBase.Host == "" {
		return nil, fmt.Errorf("invalid server URL: %s", cfg.ServerURL)
	}

	tlsCfg, err := buildTLSConfig(parsedBase.Hostname(), cfg)
	if err != nil {
		return nil, err
	}

	dialContext, err := buildDialContext(cfg)
	if err != nil {
		return nil, err
	}

	tr := &http.Transport{
		TLSClientConfig:     tlsCfg,
		DialContext:         dialContext,
		Proxy:               nil, // Explicit DBX transport routing must not be bypassed by ambient env proxies.
		MaxIdleConns:        20,
		IdleConnTimeout:     cfg.Timeout * 2,
		TLSHandshakeTimeout: cfg.Timeout,
	}

	client := &Client{
		cfg:         cfg,
		baseURL:     parsedBase,
		dialContext: dialContext,
		secrets:     cfg.AllSecrets(),
	}
	client.http = &http.Client{
		Transport: tr,
		Timeout:   cfg.Timeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxRedirects {
				req.Header.Del("Authorization")
				req.Header.Del("Cookie")
				req.Header.Del("Token")
				return fmt.Errorf("stopped after %d redirects", maxRedirects)
			}
			origin := via[0].URL
			if !strings.EqualFold(req.URL.Scheme, origin.Scheme) || !strings.EqualFold(req.URL.Host, origin.Host) {
				req.Header.Del("Authorization")
				req.Header.Del("Cookie")
				req.Header.Del("Token")
				return fmt.Errorf("cross-origin redirect rejected (%s -> %s)", origin.Host, req.URL.Host)
			}
			return nil
		},
	}
	return client, nil
}

func buildTLSConfig(serverName string, cfg EndpointConfig) (*tls.Config, error) {
	tlsCfg := &tls.Config{
		MinVersion:         tls.VersionTLS12,
		InsecureSkipVerify: cfg.InsecureTLS,
		ServerName:         serverName, // Preserve SNI even when dialing an SSH tunnel!
	}

	if len(cfg.CACertPEM) > 0 {
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(cfg.CACertPEM) {
			return nil, fmt.Errorf("failed to parse CA certificate PEM")
		}
		tlsCfg.RootCAs = pool
	}

	if len(cfg.ClientCertPEM) > 0 && len(cfg.ClientKeyPEM) > 0 {
		cert, err := tls.X509KeyPair(cfg.ClientCertPEM, cfg.ClientKeyPEM)
		if err != nil {
			return nil, fmt.Errorf("failed to parse client certificate/key pair: %w", err)
		}
		tlsCfg.Certificates = []tls.Certificate{cert}
	}
	return tlsCfg, nil
}

func (c *Client) Config() EndpointConfig { return c.cfg }
func (c *Client) AllSecrets() []string   { return append([]string(nil), c.secrets...) }

func (c *Client) buildURL(apiPath string, query url.Values) string {
	cleanPath := "/" + strings.TrimLeft(apiPath, "/")
	u := strings.TrimRight(c.baseURL.String(), "/") + cleanPath
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	return u
}

func (c *Client) attachAuth(req *http.Request) {
	if c.cfg.BearerToken != "" {
		req.Header.Set("Authorization", "Bearer "+c.cfg.BearerToken)
	} else if c.cfg.Username != "" && c.cfg.Password != "" {
		req.SetBasicAuth(c.cfg.Username, c.cfg.Password)
	}
}

// DoRaw performs an HTTP request against kube-apiserver and returns the response bytes.
func (c *Client) DoRaw(
	ctx context.Context,
	method, apiPath string,
	query url.Values,
	contentType string,
	body io.Reader,
	maxBytes int64,
) ([]byte, *APIError) {
	if maxBytes <= 0 {
		maxBytes = maxResponseBytes
	}
	req, err := http.NewRequestWithContext(ctx, method, c.buildURL(apiPath, query), body)
	if err != nil {
		return nil, NewError(ErrInvalidParams, RedactAndTruncate(err.Error(), 400, c.secrets...))
	}
	c.attachAuth(req)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	req.Header.Set("Accept", "application/json, text/plain;q=0.8, */*;q=0.5")

	resp, err := c.http.Do(req)
	if err != nil {
		return nil, NewError(ErrUpstream, "Kubernetes API 请求失败："+RedactAndTruncate(err.Error(), 400, c.secrets...))
	}
	defer resp.Body.Close()

	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil {
		return nil, NewError(ErrUpstream, "读取 Kubernetes API 响应失败："+RedactAndTruncate(err.Error(), 300, c.secrets...))
	}
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		if int64(len(data)) > maxBytes {
			return data[:maxBytes], nil
		}
		return data, nil
	}
	return nil, c.mapHTTPError(resp.StatusCode, data)
}

func (c *Client) DoJSON(ctx context.Context, method, apiPath string, query url.Values, payload any, out any) *APIError {
	var body io.Reader
	ct := ""
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return NewError(ErrInvalidParams, "请求载荷序列化失败")
		}
		body = bytes.NewReader(raw)
		ct = "application/json"
	}
	data, apiErr := c.DoRaw(ctx, method, apiPath, query, ct, body, maxResponseBytes)
	if apiErr != nil {
		return apiErr
	}
	if out == nil || len(bytes.TrimSpace(data)) == 0 {
		return nil
	}
	if err := json.Unmarshal(data, out); err != nil {
		return NewError(ErrUpstream, "解析 Kubernetes API JSON 失败："+RedactAndTruncate(err.Error(), 240, c.secrets...))
	}
	return nil
}

func (c *Client) PatchJSON(ctx context.Context, apiPath, contentType string, patch any, query url.Values, out any) *APIError {
	if contentType == "" {
		contentType = "application/merge-patch+json"
	}
	raw, err := json.Marshal(patch)
	if err != nil {
		return NewError(ErrInvalidParams, "Patch 载荷序列化失败")
	}
	data, apiErr := c.DoRaw(ctx, http.MethodPatch, apiPath, query, contentType, bytes.NewReader(raw), maxResponseBytes)
	if apiErr != nil {
		return apiErr
	}
	if out == nil || len(bytes.TrimSpace(data)) == 0 {
		return nil
	}
	if err := json.Unmarshal(data, out); err != nil {
		return NewError(ErrUpstream, "解析 Kubernetes Patch 响应失败")
	}
	return nil
}

func (c *Client) ListJSON(ctx context.Context, apiPath string, query url.Values, limit int, out any) *APIError {
	q := url.Values{}
	for k, vals := range query {
		for _, v := range vals {
			q.Add(k, v)
		}
	}
	q.Set("limit", strconv.Itoa(ClampLimit(limit)))
	return c.DoJSON(ctx, http.MethodGet, apiPath, q, nil, out)
}

func (c *Client) mapHTTPError(status int, body []byte) *APIError {
	msg := ""
	var st K8sStatus
	if err := json.Unmarshal(body, &st); err == nil && st.Message != "" {
		msg = st.Message
	} else {
		msg = strings.TrimSpace(string(body))
	}
	msg = RedactAndTruncate(msg, 480, c.secrets...)
	switch status {
	case http.StatusUnauthorized:
		return NewHTTPError(ErrAuth, status, "Kubernetes 认证失败（401）", msg)
	case http.StatusForbidden:
		return NewHTTPError(ErrForbidden, status, "Kubernetes RBAC 权限不足（403）", msg)
	case http.StatusNotFound:
		return NewHTTPError(ErrNotFound, status, "Kubernetes 资源不存在（404）", msg)
	case http.StatusConflict:
		return NewHTTPError(ErrConflict, status, "Kubernetes 资源版本冲突（409）", msg)
	case http.StatusUnprocessableEntity, http.StatusBadRequest:
		return NewHTTPError(ErrInvalidParams, status, fmt.Sprintf("Kubernetes 请求参数无效（%d）", status), msg)
	default:
		return NewHTTPError(ErrUpstream, status, fmt.Sprintf("Kubernetes API 错误（HTTP %d）", status), msg)
	}
}
