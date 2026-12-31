package service

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

type Service struct {
	mu           sync.RWMutex
	client       *k8s.Client
	status       k8s.ClusterStatus
	execMu       sync.Mutex
	execSessions map[string]*execSession
	pfMu         sync.Mutex
	portForwards map[string]*portForwardEntry
}

func New(client *k8s.Client) *Service {
	cfg := client.Config()
	return &Service{
		client: client,
		status: k8s.ClusterStatus{
			ServerURL:        cfg.ServerURL,
			AuthMode:         cfg.AuthMode,
			ContextName:      cfg.ContextName,
			DefaultNamespace: cfg.DefaultNamespace,
		},
		execSessions: map[string]*execSession{},
		portForwards: map[string]*portForwardEntry{},
	}
}

// Close releases all active interactive exec sessions and loopback port-forward listeners.
func (s *Service) Close() {
	s.CloseAllExecSessions()
	s.StopAllPortForwards()
}

func (s *Service) Client() *k8s.Client {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.client
}

func (s *Service) Status() k8s.ClusterStatus {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.status
}

func (s *Service) Connect(ctx context.Context) (k8s.ClusterStatus, *k8s.APIError) {
	var ver k8s.VersionInfo
	if err := s.client.DoJSON(ctx, http.MethodGet, "/version", nil, nil, &ver); err != nil {
		return k8s.ClusterStatus{}, err
	}
	metricsOK := s.probeMetrics(ctx)
	cfg := s.client.Config()
	st := k8s.ClusterStatus{
		Connected:        true,
		ServerURL:        cfg.ServerURL,
		AuthMode:         cfg.AuthMode,
		ContextName:      cfg.ContextName,
		DefaultNamespace: cfg.DefaultNamespace,
		GitVersion:       ver.GitVersion,
		Platform:         ver.Platform,
		MetricsAvailable: metricsOK,
		ConnectedAt:      time.Now().UTC().Format(time.RFC3339),
	}
	s.mu.Lock()
	s.status = st
	s.mu.Unlock()
	return st, nil
}

func (s *Service) Reconnect(ctx context.Context) (k8s.ClusterStatus, *k8s.APIError) {
	return s.Connect(ctx)
}

func (s *Service) probeMetrics(ctx context.Context) bool {
	pCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	_, err := s.client.DoRaw(pCtx, http.MethodGet, "/apis/metrics.k8s.io/v1beta1/nodes?limit=1", nil, "", nil, 64*1024)
	return err == nil
}

func (s *Service) RBACSelfCheck(ctx context.Context, namespace string) []k8s.RBACCheckItem {
	targets := []struct {
		group    string
		resource string
		verb     string
		scoped   bool
	}{
		{"", "nodes", "list", false},
		{"", "namespaces", "list", false},
		{"", "pods", "list", true},
		{"", "pods/log", "get", true},
		{"apps", "deployments", "list", true},
		{"apps", "deployments", "patch", true},
		{"", "services", "list", true},
		{"", "configmaps", "list", true},
		{"", "secrets", "list", true},
		{"networking.k8s.io", "ingresses", "list", true},
	}
	out := make([]k8s.RBACCheckItem, 0, len(targets))
	for _, t := range targets {
		ns := ""
		if t.scoped {
			ns = strings.TrimSpace(namespace)
		}
		sar := map[string]any{
			"apiVersion": "authorization.k8s.io/v1",
			"kind":       "SelfSubjectAccessReview",
			"spec": map[string]any{
				"resourceAttributes": map[string]any{
					"namespace": ns,
					"verb":      t.verb,
					"group":     t.group,
					"resource":  t.resource,
				},
			},
		}
		var resp struct {
			Status struct {
				Allowed bool   `json:"allowed"`
				Reason  string `json:"reason"`
			} `json:"status"`
		}
		err := s.client.DoJSON(ctx, http.MethodPost, "/apis/authorization.k8s.io/v1/selfsubjectaccessreviews", nil, sar, &resp)
		label := t.resource
		if t.group != "" {
			label = t.group + "/" + t.resource
		}
		if err != nil {
			out = append(out, k8s.RBACCheckItem{
				Resource: label,
				Verb:     t.verb,
				Allowed:  false,
				Reason:   err.Message,
			})
			continue
		}
		out = append(out, k8s.RBACCheckItem{
			Resource: label,
			Verb:     t.verb,
			Allowed:  resp.Status.Allowed,
			Reason:   resp.Status.Reason,
		})
	}
	return out
}

// --- shared JSON helpers ---

func asMap(v any) map[string]any {
	m, _ := v.(map[string]any)
	return m
}

func asSlice(v any) []any {
	s, _ := v.([]any)
	return s
}

func getString(m map[string]any, keys ...string) string {
	var cur any = m
	for _, k := range keys {
		cm, ok := cur.(map[string]any)
		if !ok {
			return ""
		}
		cur = cm[k]
	}
	s, _ := cur.(string)
	return s
}

func getBool(m map[string]any, keys ...string) bool {
	var cur any = m
	for _, k := range keys {
		cm, ok := cur.(map[string]any)
		if !ok {
			return false
		}
		cur = cm[k]
	}
	b, _ := cur.(bool)
	return b
}

func getInt(m map[string]any, keys ...string) int {
	return int(getInt64(m, keys...))
}

func getInt64(m map[string]any, keys ...string) int64 {
	var cur any = m
	for _, k := range keys {
		cm, ok := cur.(map[string]any)
		if !ok {
			return 0
		}
		cur = cm[k]
	}
	switch x := cur.(type) {
	case float64:
		return int64(x)
	case int:
		return int64(x)
	case int64:
		return x
	case json.Number:
		n, _ := x.Int64()
		return n
	case string:
		n, _ := strconv.ParseInt(strings.TrimSpace(x), 10, 64)
		return n
	default:
		return 0
	}
}

func getStringMap(m map[string]any, keys ...string) map[string]string {
	var cur any = m
	for _, k := range keys {
		cm, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = cm[k]
	}
	cm, ok := cur.(map[string]any)
	if !ok || len(cm) == 0 {
		return nil
	}
	out := make(map[string]string, len(cm))
	for k, v := range cm {
		if s, ok := v.(string); ok {
			out[k] = s
		}
	}
	return out
}

func getMap(m map[string]any, keys ...string) map[string]any {
	var cur any = m
	for _, k := range keys {
		cm, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = cm[k]
	}
	cm, _ := cur.(map[string]any)
	return cm
}

func getSlice(m map[string]any, keys ...string) []any {
	var cur any = m
	for _, k := range keys {
		cm, ok := cur.(map[string]any)
		if !ok {
			return nil
		}
		cur = cm[k]
	}
	s, _ := cur.([]any)
	return s
}

func parseCPUMilli(raw string) int64 {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0
	}
	if strings.HasSuffix(s, "n") {
		n, _ := strconv.ParseInt(strings.TrimSuffix(s, "n"), 10, 64)
		return n / 1_000_000
	}
	if strings.HasSuffix(s, "u") {
		n, _ := strconv.ParseInt(strings.TrimSuffix(s, "u"), 10, 64)
		return n / 1_000
	}
	if strings.HasSuffix(s, "m") {
		n, _ := strconv.ParseInt(strings.TrimSuffix(s, "m"), 10, 64)
		return n
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return 0
	}
	return int64(f * 1000)
}

func parseMemBytes(raw string) int64 {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0
	}
	suffixes := []struct {
		suffix string
		mult   float64
	}{
		{"Ki", 1024},
		{"Mi", 1024 * 1024},
		{"Gi", 1024 * 1024 * 1024},
		{"Ti", 1024 * 1024 * 1024 * 1024},
		{"K", 1000},
		{"M", 1000 * 1000},
		{"G", 1000 * 1000 * 1000},
		{"T", 1000 * 1000 * 1000 * 1000},
	}
	for _, sf := range suffixes {
		if strings.HasSuffix(s, sf.suffix) {
			f, err := strconv.ParseFloat(strings.TrimSuffix(s, sf.suffix), 64)
			if err != nil {
				return 0
			}
			return int64(f * sf.mult)
		}
	}
	n, _ := strconv.ParseInt(s, 10, 64)
	return n
}

func namespacedPath(base, ns, resource string) (string, *k8s.APIError) {
	trimmed := strings.TrimSpace(ns)
	if trimmed == "" || strings.EqualFold(trimmed, "_all") || strings.EqualFold(trimmed, "all") {
		return base + "/" + resource, nil
	}
	encNS, err := k8s.EncodeSegment(trimmed)
	if err != nil {
		return "", err
	}
	return base + "/namespaces/" + encNS + "/" + resource, nil
}
