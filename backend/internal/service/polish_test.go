package service

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/pem"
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
