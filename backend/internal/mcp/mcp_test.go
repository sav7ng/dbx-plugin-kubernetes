package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/service"
)

func TestManifestMCPParityAndSchema(t *testing.T) {
	manifestPath := filepath.Join("..", "..", "..", "manifest.json")
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		t.Fatalf("read manifest.json: %v", err)
	}

	var manifest struct {
		Contributions []struct {
			Type          string `json:"type"`
			ExternalTools bool   `json:"external_tools"`
			AITools       bool   `json:"ai_tools"`
			Toolsets      []struct {
				ID string `json:"id"`
			} `json:"toolsets"`
			Tools map[string]struct {
				Toolset string `json:"toolset"`
				Access  string `json:"access"`
			} `json:"tools"`
		} `json:"contributions"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatalf("parse manifest.json: %v", err)
	}

	var mcpToolsManifest map[string]struct {
		Toolset string `json:"toolset"`
		Access  string `json:"access"`
	}
	foundMCP := false
	for _, c := range manifest.Contributions {
		if c.Type == "mcp" {
			foundMCP = true
			if !c.ExternalTools || !c.AITools {
				t.Fatalf("expected external_tools and ai_tools to be true")
			}
			if len(c.Toolsets) != 7 {
				t.Fatalf("expected 7 toolsets, got %d", len(c.Toolsets))
			}
			mcpToolsManifest = c.Tools
		}
	}
	if !foundMCP {
		t.Fatalf("manifest.json missing mcp contribution")
	}

	tools := Tools()
	if len(tools) != 38 {
		t.Fatalf("expected 38 MCP tools, got %d", len(tools))
	}
	if len(mcpToolsManifest) != len(tools) {
		t.Fatalf("manifest tools count (%d) != Go Tools() count (%d)", len(mcpToolsManifest), len(tools))
	}

	forbiddenProps := map[string]bool{
		"connectionId":       true,
		"bearer_token":       true,
		"kubeconfig_content": true,
		"client_key_pem":     true,
		"password":           true,
	}
	validProp := regexp.MustCompile(`^[a-zA-Z0-9_]+$`)
	seen := map[string]bool{}
	for _, tool := range tools {
		if seen[tool.Name] {
			t.Fatalf("duplicate tool name: %s", tool.Name)
		}
		seen[tool.Name] = true

		decl, ok := mcpToolsManifest[tool.Name]
		if !ok {
			t.Fatalf("tool %s missing from manifest.json", tool.Name)
		}

		readOnly, _ := tool.Annotations["readOnlyHint"].(bool)
		destructive, _ := tool.Annotations["destructiveHint"].(bool)
		switch decl.Access {
		case "read":
			if !readOnly {
				t.Errorf("read tool %s must set readOnlyHint: true", tool.Name)
			}
			if destructive {
				t.Errorf("read tool %s must not set destructiveHint", tool.Name)
			}
		case "write":
			if readOnly {
				t.Errorf("write tool %s must not set readOnlyHint: true", tool.Name)
			}
		case "full":
			if readOnly {
				t.Errorf("full tool %s must not set readOnlyHint: true", tool.Name)
			}
			if !destructive {
				t.Errorf("full tool %s must set destructiveHint: true", tool.Name)
			}
		default:
			t.Errorf("unexpected access %q on tool %s", decl.Access, tool.Name)
		}

		props, _ := tool.InputSchema["properties"].(map[string]any)
		for k := range props {
			if !validProp.MatchString(k) {
				t.Errorf("tool %s has non-portable property name %q", tool.Name, k)
			}
			if forbiddenProps[k] {
				t.Errorf("tool %s must NOT expose credential/connection property %q", tool.Name, k)
			}
		}
	}
}

func TestReleaseOrchestrationPrimitivesViaMCP(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/version":
			_, _ = w.Write([]byte(`{"major":"1","minor":"30","gitVersion":"v1.30.1"}`))
		case "/api/v1/nodes":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"n1"},"status":{"conditions":[{"type":"Ready","status":"True"}]}}]}`))
		case "/apis/metrics.k8s.io/v1beta1/nodes":
			w.WriteHeader(http.StatusNotFound)
		case "/apis/apps/v1/namespaces/prod/deployments/api":
			_, _ = w.Write([]byte(`{"metadata":{"name":"api","namespace":"prod","generation":1},"spec":{"replicas":2},"status":{"readyReplicas":1,"availableReplicas":1,"updatedReplicas":1}}`))
		case "/api/v1/namespaces/prod/pods":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"api-bad","namespace":"prod"},"spec":{"containers":[{"name":"app"}]},"status":{"phase":"Running","containerStatuses":[{"name":"app","ready":false,"state":{"waiting":{"reason":"CrashLoopBackOff"}}}]}}]}`))
		case "/api/v1/namespaces/prod/secrets/top-secret":
			_, _ = w.Write([]byte(`{"apiVersion":"v1","kind":"Secret","metadata":{"name":"top-secret","namespace":"prod"},"data":{"token":"c2VjcmV0LXZhbHVl"}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, err := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	svc := service.New(client)

	res := Call(context.Background(), svc, "check_cluster_readiness", map[string]any{
		"namespace":     "prod",
		"workloads":     []any{"api"},
		"minReadyNodes": float64(1),
	})
	content := res["content"].([]map[string]any)[0]["text"].(string)
	if !strings.Contains(content, `"ready": false`) || !strings.Contains(content, "CrashLoopBackOff") {
		t.Fatalf("expected readiness gate blocker, got: %s", content)
	}

	ymlRes := Call(context.Background(), svc, "get_resource_yaml", map[string]any{
		"kind":      "Secret",
		"namespace": "prod",
		"name":      "top-secret",
	})
	ymlText := ymlRes["content"].([]map[string]any)[0]["text"].(string)
	if strings.Contains(ymlText, "c2VjcmV0LXZhbHVl") || !strings.Contains(ymlText, "<REDACTED>") {
		t.Fatalf("expected Secret YAML to be masked, got: %s", ymlText)
	}
}
