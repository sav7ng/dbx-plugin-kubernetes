package service

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func TestPodsContinuePaginationAndMetricsMerge(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v1/namespaces/prod/pods":
			cont := r.URL.Query().Get("continue")
			if cont == "" {
				_, _ = w.Write([]byte(`{"metadata":{"continue":"tok-page-2","remainingItemCount":1},"items":[{"metadata":{"name":"api-0","namespace":"prod"},"spec":{"nodeName":"n1","containers":[{"name":"app","image":"nginx"}]},"status":{"phase":"Running","containerStatuses":[{"name":"app","ready":true,"state":{"running":{}}}]}}]}`))
			} else if cont == "tok-page-2" {
				_, _ = w.Write([]byte(`{"metadata":{},"items":[{"metadata":{"name":"api-1","namespace":"prod"},"spec":{"nodeName":"n1","containers":[{"name":"app","image":"nginx"}]},"status":{"phase":"Running","containerStatuses":[{"name":"app","ready":true,"state":{"running":{}}}]}}]}`))
			}
		case "/apis/metrics.k8s.io/v1beta1/namespaces/prod/pods":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"api-0","namespace":"prod"},"containers":[{"name":"app","usage":{"cpu":"250m","memory":"128Mi"}}]}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	p1, err := svc.ListPodsPage(context.Background(), "prod", "", "", "", "", 1)
	if err != nil {
		t.Fatal(err)
	}
	if p1.ContinueToken != "tok-page-2" || p1.RemainingItemCount != 1 || !p1.MetricsAvailable {
		t.Fatalf("unexpected page 1 metadata: %+v", p1)
	}
	if p1.Items[0].CPUUsageMilli != 250 || p1.Items[0].MemUsageBytes != 128*1024*1024 {
		t.Fatalf("expected merged pod metrics, got %+v", p1.Items[0])
	}
	p2, err := svc.ListPodsPage(context.Background(), "prod", "", "", "", p1.ContinueToken, 1)
	if err != nil || len(p2.Items) != 1 || p2.Items[0].Name != "api-1" {
		t.Fatalf("unexpected page 2: %+v err=%v", p2, err)
	}
}

func TestCronJobSuspendAndWorkloadAggregatedLogs(t *testing.T) {
	patchedSuspend := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPatch && r.URL.Path == "/apis/batch/v1/namespaces/prod/cronjobs/nightly":
			patchedSuspend = true
			_, _ = w.Write([]byte(`{}`))
		case r.Method == http.MethodGet && r.URL.Path == "/apis/apps/v1/namespaces/prod/deployments/web":
			_, _ = w.Write([]byte(`{"metadata":{"name":"web","namespace":"prod"},"spec":{"selector":{"matchLabels":{"app":"web"}}}}`))
		case r.URL.Path == "/api/v1/namespaces/prod/pods":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"web-a","namespace":"prod"},"status":{"phase":"Running"}},{"metadata":{"name":"web-b","namespace":"prod"},"status":{"phase":"Running"}}]}`))
		case r.URL.Path == "/api/v1/namespaces/prod/pods/web-a/log":
			_, _ = w.Write([]byte("line-from-a\n"))
		case r.URL.Path == "/api/v1/namespaces/prod/pods/web-b/log":
			_, _ = w.Write([]byte("line-from-b\n"))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	if _, err := svc.SuspendCronJob(context.Background(), "prod", "nightly", true); err != nil || !patchedSuspend {
		t.Fatalf("SuspendCronJob failed: %v", err)
	}
	logs, err := svc.GetWorkloadLogs(context.Background(), "Deployment", "prod", "web", 50)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(logs.Content, "[web-a] line-from-a") || !strings.Contains(logs.Content, "[web-b] line-from-b") {
		t.Fatalf("expected aggregated prefixed logs, got: %s", logs.Content)
	}
}

func TestNodeDrainRespectsDaemonSetAndUsesEviction(t *testing.T) {
	evicted := []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPatch && r.URL.Path == "/api/v1/nodes/worker-1":
			_, _ = w.Write([]byte(`{}`))
		case r.Method == http.MethodGet && r.URL.Path == "/api/v1/pods":
			_, _ = w.Write([]byte(`{"items":[
				{"metadata":{"name":"app-1","namespace":"prod"},"status":{"phase":"Running"}},
				{"metadata":{"name":"ds-agent","namespace":"kube-system","ownerReferences":[{"kind":"DaemonSet","name":"fluentd"}]},"status":{"phase":"Running"}},
				{"metadata":{"name":"done-job","namespace":"batch"},"status":{"phase":"Succeeded"}}
			]}`))
		case r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/eviction"):
			evicted = append(evicted, r.URL.Path)
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"status":"Success"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	res, err := svc.DrainNode(context.Background(), "worker-1")
	if err != nil {
		t.Fatal(err)
	}
	if len(evicted) != 1 || len(res.Evicted) != 1 || len(res.Skipped) != 2 {
		t.Fatalf("unexpected drain result: %+v evicted=%v", res, evicted)
	}
}

func TestTLSSecretExpiryParsing(t *testing.T) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(42),
		Subject:      pkix.Name{CommonName: "api.example.com"},
		DNSNames:     []string{"api.example.com", "www.example.com"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(15 * 24 * time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	certB64 := base64.StdEncoding.EncodeToString(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"app-tls","namespace":"prod"},"type":"kubernetes.io/tls","data":{"tls.crt":"` + certB64 + `","tls.key":"cHJpdmF0ZS1rZXk="}}]}`))
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)
	list, sErr := svc.ListSecrets(context.Background(), "prod", "")
	if sErr != nil || len(list) != 1 {
		t.Fatalf("ListSecrets failed: %+v err=%v", list, sErr)
	}
	sec := list[0]
	if sec.TLSSubject != "api.example.com" || sec.TLSDaysRemaining == nil || *sec.TLSDaysRemaining < 13 || sec.TLSExpired {
		t.Fatalf("unexpected TLS metadata: %+v", sec)
	}
}

func TestCreateResourceManifestWithDryRunAndGovernance(t *testing.T) {
	sawDryRun := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/v1/namespaces/prod/configmaps":
			sawDryRun = r.URL.Query().Get("dryRun") == "All"
			_, _ = w.Write([]byte(`{"metadata":{"name":"demo","namespace":"prod","resourceVersion":"1"}}`))
		case r.URL.Path == "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"web-hpa","namespace":"prod"},"spec":{"scaleTargetRef":{"kind":"Deployment","name":"web"},"minReplicas":2,"maxReplicas":10,"metrics":[{"type":"Resource","resource":{"name":"cpu","target":{"averageUtilization":70}}}]},"status":{"currentReplicas":2,"desiredReplicas":3}}]}`))
		case r.URL.Path == "/apis/networking.k8s.io/v1/namespaces/prod/networkpolicies":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"deny-all","namespace":"prod"},"spec":{"podSelector":{"matchLabels":{"app":"web"}},"policyTypes":["Ingress"],"ingress":[{}]}}]}`))
		case r.URL.Path == "/api/v1/namespaces/prod/resourcequotas":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"team-q","namespace":"prod"},"status":{"hard":{"pods":"20"},"used":{"pods":"5"}}}]}`))
		case r.URL.Path == "/apis/rbac.authorization.k8s.io/v1/namespaces/prod/roles":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"reader","namespace":"prod"},"rules":[{"verbs":["get"],"resources":["pods"]}]}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	if _, err := svc.CreateResourceManifest(context.Background(), map[string]any{"kind": "Secret", "metadata": map[string]any{"name": "bad"}}, "prod", true); err == nil {
		t.Fatal("generic Secret creation must be blocked")
	}
	if _, err := svc.CreateResourceManifest(context.Background(), map[string]any{"apiVersion": "v1", "kind": "ConfigMap", "metadata": map[string]any{"name": "demo"}}, "prod", true); err != nil || !sawDryRun {
		t.Fatalf("CreateResourceManifest dryRun failed: err=%v sawDryRun=%v", err, sawDryRun)
	}
	if hpas, err := svc.ListHPAs(context.Background(), "prod", ""); err != nil || len(hpas) != 1 || hpas[0].MetricsSummary != "cpu:70%" {
		t.Fatalf("ListHPAs failed: %+v err=%v", hpas, err)
	}
	if nps, err := svc.ListNetworkPolicies(context.Background(), "prod", ""); err != nil || len(nps) != 1 || nps[0].IngressRules != 1 {
		t.Fatalf("ListNetworkPolicies failed: %+v err=%v", nps, err)
	}
	if qs, err := svc.ListQuotas(context.Background(), "prod"); err != nil || len(qs) != 1 || qs[0].Used["pods"] != "5" {
		t.Fatalf("ListQuotas failed: %+v err=%v", qs, err)
	}
	if rb, err := svc.ListRBAC(context.Background(), "Role", "prod", ""); err != nil || len(rb) != 1 || rb[0].RuleCount != 1 {
		t.Fatalf("ListRBAC failed: %+v err=%v", rb, err)
	}
}

func intPtr(v int) *int { return &v }

func TestUpdateAndBatchUpdateHPAs(t *testing.T) {
	var lastPatch map[string]any
	getCount := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"web-hpa","namespace":"prod"},"spec":{"scaleTargetRef":{"kind":"Deployment","name":"web"},"minReplicas":2,"maxReplicas":10,"metrics":[{"type":"Resource","resource":{"name":"cpu","target":{"type":"Utilization","averageUtilization":70}}},{"type":"Resource","resource":{"name":"memory","target":{"type":"Utilization","averageUtilization":80}}}]}}]}`))
		case r.Method == http.MethodGet && r.URL.Path == "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers/web-hpa":
			getCount++
			_, _ = w.Write([]byte(`{"metadata":{"name":"web-hpa","namespace":"prod"},"spec":{"minReplicas":2,"maxReplicas":10,"metrics":[{"type":"Resource","resource":{"name":"cpu","target":{"type":"Utilization","averageUtilization":70}}},{"type":"External","external":{"metric":{"name":"queue_depth"}}}]}}`))
		case r.Method == http.MethodPatch && r.URL.Path == "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers/web-hpa":
			body, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(body, &lastPatch)
			_, _ = w.Write([]byte(`{"spec":{"minReplicas":3,"maxReplicas":12}}`))
		case r.Method == http.MethodPatch && r.URL.Path == "/apis/autoscaling/v2/namespaces/prod/horizontalpodautoscalers/api-hpa":
			_, _ = w.Write([]byte(`{"spec":{"minReplicas":3,"maxReplicas":12}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	// Verify ListHPAs parses CPU and Memory target utilization.
	list, err := svc.ListHPAs(context.Background(), "prod", "")
	if err != nil || len(list) != 1 {
		t.Fatalf("ListHPAs failed: %+v err=%v", list, err)
	}
	if list[0].CPUTargetUtilization == nil || *list[0].CPUTargetUtilization != 70 {
		t.Fatalf("expected cpu util 70, got %+v", list[0].CPUTargetUtilization)
	}
	if list[0].MemoryTargetUtilization == nil || *list[0].MemoryTargetUtilization != 80 {
		t.Fatalf("expected memory util 80, got %+v", list[0].MemoryTargetUtilization)
	}

	// Validation errors.
	if _, e := svc.UpdateHPA(context.Background(), k8s.HPAUpdateItem{Namespace: "prod", Name: "web-hpa"}); e == nil {
		t.Fatal("expected error for empty update")
	}
	if _, e := svc.UpdateHPA(context.Background(), k8s.HPAUpdateItem{Namespace: "prod", Name: "web-hpa", MinReplicas: intPtr(10), MaxReplicas: intPtr(5)}); e == nil {
		t.Fatal("expected error for min > max")
	}
	if _, e := svc.UpdateHPA(context.Background(), k8s.HPAUpdateItem{Namespace: "prod", Name: "web-hpa", MaxReplicas: intPtr(300)}); e == nil {
		t.Fatal("expected error for out-of-range maxReplicas")
	}
	if _, e := svc.UpdateHPA(context.Background(), k8s.HPAUpdateItem{Namespace: "prod", Name: "web-hpa", CPUTargetUtilization: intPtr(1500)}); e == nil {
		t.Fatal("expected error for out-of-range CPU utilization")
	}

	// Min/max only should NOT GET first.
	if _, e := svc.UpdateHPA(context.Background(), k8s.HPAUpdateItem{Namespace: "prod", Name: "web-hpa", MinReplicas: intPtr(3), MaxReplicas: intPtr(12)}); e != nil {
		t.Fatalf("min/max update failed: %v", e)
	}
	if getCount != 0 {
		t.Fatalf("expected 0 GETs for min/max only patch, got %d", getCount)
	}

	// Updating CPU utilization preserves External metric and updates CPU in place.
	if _, e := svc.UpdateHPA(context.Background(), k8s.HPAUpdateItem{Namespace: "prod", Name: "web-hpa", CPUTargetUtilization: intPtr(65), MemoryTargetUtilization: intPtr(85)}); e != nil {
		t.Fatalf("metrics update failed: %v", e)
	}
	if getCount != 1 {
		t.Fatalf("expected 1 GET for metrics update, got %d", getCount)
	}
	specMap := asMap(lastPatch["spec"])
	metrics := getSlice(specMap, "metrics")
	if len(metrics) != 3 {
		t.Fatalf("expected 3 metrics (cpu updated, external preserved, memory added), got %d: %+v", len(metrics), metrics)
	}
	if getInt(asMap(metrics[0]), "resource", "target", "averageUtilization") != 65 {
		t.Fatalf("expected updated cpu utilization 65, got %+v", metrics[0])
	}
	if getString(asMap(metrics[1]), "type") != "External" {
		t.Fatalf("expected external metric preserved, got %+v", metrics[1])
	}
	if getString(asMap(metrics[2]), "resource", "name") != "memory" || getInt(asMap(metrics[2]), "resource", "target", "averageUtilization") != 85 {
		t.Fatalf("expected memory metric 85 appended, got %+v", metrics[2])
	}

	// Batch update: partial success and order preservation.
	batchRes, bErr := svc.BatchUpdateHPAs(context.Background(), []k8s.HPAUpdateItem{
		{Namespace: "prod", Name: "web-hpa", MinReplicas: intPtr(3)},
		{Namespace: "prod", Name: "bad-hpa", MinReplicas: intPtr(10), MaxReplicas: intPtr(2)},
		{Namespace: "prod", Name: "api-hpa", MaxReplicas: intPtr(12)},
	})
	if bErr != nil {
		t.Fatalf("BatchUpdateHPAs failed: %v", bErr)
	}
	if batchRes.Total != 3 || batchRes.Succeeded != 2 || batchRes.Failed != 1 {
		t.Fatalf("unexpected batch summary: %+v", batchRes)
	}
	if !batchRes.Results[0].Success || batchRes.Results[0].Name != "web-hpa" {
		t.Fatalf("unexpected result[0]: %+v", batchRes.Results[0])
	}
	if batchRes.Results[1].Success || batchRes.Results[1].Name != "bad-hpa" {
		t.Fatalf("unexpected result[1]: %+v", batchRes.Results[1])
	}
	if !batchRes.Results[2].Success || batchRes.Results[2].Name != "api-hpa" {
		t.Fatalf("unexpected result[2]: %+v", batchRes.Results[2])
	}
}

func TestBatchUpdateWorkloadImages(t *testing.T) {
	patched := map[string]string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/apis/apps/v1/namespaces/prod/deployments":
			_, _ = w.Write([]byte(`{"items":[{"metadata":{"name":"web","namespace":"prod"},"spec":{"replicas":2,"template":{"spec":{"containers":[{"name":"app","image":"repo/web:v1"},{"name":"sidecar","image":"repo/envoy:v1"}]}}},"status":{"readyReplicas":2,"availableReplicas":2,"updatedReplicas":2}}]}`))
		case r.Method == http.MethodPatch && r.URL.Path == "/apis/apps/v1/namespaces/prod/deployments/web":
			body, _ := io.ReadAll(r.Body)
			patched["web"] = string(body)
			_, _ = w.Write([]byte(`{"metadata":{"generation":2}}`))
		case r.Method == http.MethodPatch && r.URL.Path == "/apis/apps/v1/namespaces/prod/statefulsets/worker":
			body, _ := io.ReadAll(r.Body)
			patched["worker"] = string(body)
			_, _ = w.Write([]byte(`{"metadata":{"generation":3}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	client, _ := k8s.NewClient(k8s.EndpointConfig{ServerURL: srv.URL, Timeout: 5 * time.Second})
	svc := New(client)

	wls, err := svc.ListWorkloads(context.Background(), "Deployment", "prod", "")
	if err != nil || len(wls) != 1 || len(wls[0].Containers) != 2 {
		t.Fatalf("expected 2 containers in WorkloadSummary, got %+v err=%v", wls, err)
	}
	if wls[0].Containers[1].Name != "sidecar" || wls[0].Containers[1].Image != "repo/envoy:v1" {
		t.Fatalf("unexpected container metadata: %+v", wls[0].Containers)
	}

	res, bErr := svc.BatchUpdateWorkloadImages(context.Background(), []k8s.BatchWorkloadImageItem{
		{Kind: "Deployment", Namespace: "prod", Name: "web", Container: "app", Image: "repo/web:v2"},
		{Kind: "CronJob", Namespace: "prod", Name: "nightly", Container: "job", Image: "repo/job:v2"},
		{Kind: "StatefulSet", Namespace: "prod", Name: "worker", Container: "worker", Image: "repo/worker:v2"},
	})
	if bErr != nil {
		t.Fatalf("BatchUpdateWorkloadImages failed: %v", bErr)
	}
	if res.Total != 3 || res.Succeeded != 2 || res.Failed != 1 {
		t.Fatalf("unexpected batch result: %+v", res)
	}
	if !strings.Contains(patched["web"], "repo/web:v2") || !strings.Contains(patched["worker"], "repo/worker:v2") {
		t.Fatalf("expected patched images, got %+v", patched)
	}
	if res.Results[1].Success {
		t.Fatalf("expected unsupported kind CronJob to fail cleanly")
	}
}
