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

func TestWorkloadEnrichmentAndImmutableFlags(t *testing.T) {
	svc, closeFn := newMockK8sService(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/apis/apps/v1/namespaces/prod/deployments/gw":
			_, _ = w.Write([]byte(`{"metadata":{"name":"gw","namespace":"prod","labels":{"k8s.kuboard.cn/layer":"gateway","app":"gw"},"annotations":{"k8s.kuboard.cn/displayName":"API Gateway"}},"spec":{"replicas":2,"selector":{"matchLabels":{"app":"gw"}},"template":{"metadata":{"labels":{"app":"gw"}},"spec":{"containers":[{"name":"gw","image":"nginx:1.27","imagePullPolicy":"IfNotPresent"}]}}},"status":{"readyReplicas":2,"availableReplicas":2,"updatedReplicas":2}}`))
		case "/api/v1/namespaces/prod/pods":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"gw-rs1-pod1","namespace":"prod","ownerReferences":[{"kind":"ReplicaSet","name":"gw-rs1","controller":true}]},"spec":{"nodeName":"n1","containers":[{"name":"gw","image":"nginx:1.27","imagePullPolicy":"IfNotPresent"}]},"status":{"phase":"Running","podIP":"10.0.0.5","hostIP":"192.168.1.2","conditions":[{"type":"Ready","status":"True","lastTransitionTime":"2026-12-01T00:00:00Z"}],"containerStatuses":[{"name":"gw","ready":true,"state":{"running":{"startedAt":"2026-12-01T00:00:00Z"}}}]}}]}`))
		case "/apis/apps/v1/namespaces/prod/replicasets":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"gw-rs1","annotations":{"deployment.kubernetes.io/revision":"5"},"ownerReferences":[{"kind":"Deployment","name":"gw"}]},"spec":{"template":{"spec":{"containers":[{"name":"gw","image":"nginx:1.27"}]}}},"status":{"replicas":2,"readyReplicas":2}}]}`))
		case "/api/v1/namespaces/prod/services":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"gw-svc","namespace":"prod"},"spec":{"type":"NodePort","clusterIP":"10.96.0.1","selector":{"app":"gw"},"ports":[{"port":80,"nodePort":30080,"protocol":"TCP"}]}}]}`))
		case "/api/v1/namespaces/prod/endpoints":
			_, _ = w.Write([]byte(`{"items":[]}`))
		case "/apis/networking.k8s.io/v1/namespaces/prod/ingresses":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"gw-ing","namespace":"prod"},"spec":{"rules":[{"host":"gw.example.com","http":{"paths":[{"path":"/","pathType":"Prefix","backend":{"service":{"name":"gw-svc","port":{"number":80}}}}]}}]}}]}`))
		case "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"gw-hpa","namespace":"prod"},"spec":{"scaleTargetRef":{"kind":"Deployment","name":"gw"},"minReplicas":2,"maxReplicas":10},"status":{"currentReplicas":2,"desiredReplicas":2}}]}`))
		case "/api/v1/namespaces/prod/events", "/apis/metrics.k8s.io/v1beta1/namespaces/prod/pods":
			_, _ = w.Write([]byte(`{"items":[]}`))
		case "/api/v1/namespaces/prod/configmaps":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"app-cm","namespace":"prod"},"immutable":true,"data":{"a":"1"}}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})
	defer closeFn()

	det, err := svc.GetWorkload(context.Background(), "Deployment", "prod", "gw")
	if err != nil {
		t.Fatalf("GetWorkload failed: %v", err)
	}
	summary := det["summary"].(k8s.WorkloadSummary)
	if summary.Layer != "gateway" || summary.Description != "API Gateway" {
		t.Fatalf("unexpected layer/desc: %+v", summary)
	}
	pods := det["pods"].([]k8s.PodSummary)
	if len(pods) != 1 || pods[0].OwnerName != "gw-rs1" || len(pods[0].Conditions) != 1 || pods[0].Containers[0].ImagePullPolicy != "IfNotPresent" {
		t.Fatalf("unexpected enriched pod: %+v", pods)
	}
	svcs := det["services"].([]k8s.ServiceSummary)
	ings := det["ingresses"].([]k8s.IngressSummary)
	if len(svcs) != 1 || svcs[0].Name != "gw-svc" || len(ings) != 1 || ings[0].Name != "gw-ing" || det["hpa"] == nil {
		t.Fatalf("expected correlated service/ingress/hpa, got svcs=%+v ings=%+v hpa=%+v", svcs, ings, det["hpa"])
	}

	cms, cErr := svc.ListConfigMaps(context.Background(), "prod", "")
	if cErr != nil || len(cms) != 1 || !cms[0].Immutable {
		t.Fatalf("expected immutable configmap, got %+v, err=%v", cms, cErr)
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
