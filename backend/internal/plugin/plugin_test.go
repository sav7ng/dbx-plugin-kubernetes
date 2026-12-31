package plugin

import (
	"net/http"
	"net/http/httptest"
	"strings"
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
