package service

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func newMockK8sService(t *testing.T, handler http.HandlerFunc) (*Service, func()) {
	t.Helper()
	srv := httptest.NewServer(handler)
	client, err := k8s.NewClient(k8s.EndpointConfig{
		ServerURL:   srv.URL,
		BearerToken: "mock-token-secret-xyz123",
		Timeout:     5 * time.Second,
	})
	if err != nil {
		srv.Close()
		t.Fatal(err)
	}
	return New(client), srv.Close
}

func TestOverviewPartialRBACAndMetricsFallback(t *testing.T) {
	svc, closeFn := newMockK8sService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/version":
			_, _ = w.Write([]byte(`{"major":"1","minor":"30","gitVersion":"v1.30.0","platform":"linux/amd64"}`))
		case "/api/v1/nodes":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"node-1","labels":{"node-role.kubernetes.io/control-plane":""}},"status":{"conditions":[{"type":"Ready","status":"True"}],"capacity":{"cpu":"4","memory":"8Gi"},"allocatable":{"cpu":"3800m","memory":"7Gi","pods":"110"}}}]}`))
		case "/apis/metrics.k8s.io/v1beta1/nodes":
			w.WriteHeader(http.StatusNotFound)
		case "/api/v1/namespaces":
			w.WriteHeader(http.StatusForbidden)
			_, _ = w.Write([]byte(`{"kind":"Status","status":"Failure","message":"namespaces forbidden","code":403}`))
		case "/api/v1/pods":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"web-0","namespace":"default"},"spec":{"nodeName":"node-1","containers":[{"name":"app","image":"nginx:1.27"}]},"status":{"phase":"Running","containerStatuses":[{"name":"app","ready":true,"state":{"running":{}}}]}}]}`))
		case "/apis/apps/v1/deployments":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"web","namespace":"default"},"spec":{"replicas":1,"template":{"spec":{"containers":[{"name":"app","image":"nginx:1.27"}]}}},"status":{"readyReplicas":1,"availableReplicas":1,"updatedReplicas":1}}]}`))
		case "/apis/apps/v1/statefulsets", "/apis/apps/v1/daemonsets", "/api/v1/events":
			_, _ = w.Write([]byte(`{"items":[]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})
	defer closeFn()

	ov, err := svc.Overview(context.Background(), "")
	if err != nil {
		t.Fatalf("Overview should degrade gracefully, got error: %v", err)
	}
	if ov.MetricsAvailable {
		t.Fatal("expected MetricsAvailable=false when metrics API returns 404")
	}
	if ov.NodeCounts.Ready != 1 || ov.PodCounts.Running != 1 || ov.WorkloadCounts.DeploymentsReady != 1 {
		t.Fatalf("unexpected overview counts: %+v", ov)
	}
	if len(ov.PartialErrors) == 0 || !strings.Contains(strings.Join(ov.PartialErrors, " "), "namespaces") {
		t.Fatalf("expected partialErrors to record namespaces 403, got: %v", ov.PartialErrors)
	}
}

func TestPodLogsRedactedAndSecretListMasked(t *testing.T) {
	svc, closeFn := newMockK8sService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/namespaces/prod/pods/api-1/log":
			_, _ = w.Write([]byte("started\nAuthorization: Bearer mock-token-secret-xyz123\nok\n"))
		case "/api/v1/namespaces/prod/secrets":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"db-secret","namespace":"prod"},"type":"Opaque","data":{"password":"c3VwZXItc2VjcmV0"}}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})
	defer closeFn()

	logs, err := svc.GetPodLogs(context.Background(), "prod", "api-1", "api", false, 100, 0, false)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(logs.Content, "mock-token-secret-xyz123") {
		t.Fatalf("token leaked in pod logs: %s", logs.Content)
	}

	secrets, sErr := svc.ListSecrets(context.Background(), "prod", "")
	if sErr != nil {
		t.Fatal(sErr)
	}
	raw, _ := json.Marshal(secrets)
	if strings.Contains(string(raw), "c3VwZXItc2VjcmV0") {
		t.Fatalf("secret value leaked in ListSecrets: %s", string(raw))
	}
	if len(secrets) != 1 || secrets[0].KeyCount != 1 || secrets[0].Keys[0] != "password" {
		t.Fatalf("unexpected secret metadata: %+v", secrets)
	}
}

func TestRolloutImageAndWait(t *testing.T) {
	var polls int32
	svc, closeFn := newMockK8sService(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPatch && r.URL.Path == "/apis/apps/v1/namespaces/prod/deployments/order-api":
			_, _ = w.Write([]byte(`{"metadata":{"name":"order-api","namespace":"prod","generation":3}}`))
		case r.Method == http.MethodGet && r.URL.Path == "/apis/apps/v1/namespaces/prod/deployments/order-api":
			n := atomic.AddInt32(&polls, 1)
			if n < 2 {
				_, _ = w.Write([]byte(`{"metadata":{"name":"order-api","namespace":"prod","generation":3},"spec":{"replicas":2},"status":{"observedGeneration":2,"updatedReplicas":1,"readyReplicas":1,"availableReplicas":1}}`))
			} else {
				_, _ = w.Write([]byte(`{"metadata":{"name":"order-api","namespace":"prod","generation":3},"spec":{"replicas":2},"status":{"observedGeneration":3,"updatedReplicas":2,"readyReplicas":2,"availableReplicas":2}}`))
			}
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})
	defer closeFn()

	res, err := svc.RolloutImageAndWait(context.Background(), RolloutWaitInput{
		Kind:           "Deployment",
		Namespace:      "prod",
		Name:           "order-api",
		Container:      "app",
		Image:          "registry.example.com/order-api:v2",
		TimeoutSeconds: 10,
		PollIntervalMs: 50,
	})
	if err != nil {
		t.Fatal(err)
	}
	if !res.Success || res.Status != "succeeded" || res.ReadyReplicas != 2 {
		t.Fatalf("unexpected rollout result: %+v", res)
	}
}
