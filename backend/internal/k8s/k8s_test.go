package k8s

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/pem"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestKubeconfigParseYAMLAndJSON(t *testing.T) {
	fakeCA := base64.StdEncoding.EncodeToString([]byte("FAKE-CA-CERT"))
	fakeCert := base64.StdEncoding.EncodeToString([]byte("FAKE-CLIENT-CERT"))
	fakeKey := base64.StdEncoding.EncodeToString([]byte("FAKE-CLIENT-KEY"))

	yamlKC := `
apiVersion: v1
kind: Config
current-context: prod-ctx
clusters:
- name: prod-cluster
  cluster:
    server: https://k8s-prod.example.com:6443
    certificate-authority-data: ` + fakeCA + `
contexts:
- name: prod-ctx
  context:
    cluster: prod-cluster
    user: prod-user
    namespace: orders
users:
- name: prod-user
  user:
    client-certificate-data: ` + fakeCert + `
    client-key-data: ` + fakeKey + `
`
	parsed, err := ParseKubeconfig(yamlKC, "", "")
	if err != nil {
		t.Fatalf("unexpected YAML parse error: %v", err)
	}
	if parsed.ActiveContext != "prod-ctx" || parsed.Namespace != "orders" || parsed.AuthType != "client_cert" {
		t.Fatalf("unexpected parsed context: %+v", parsed)
	}
	if parsed.Server != "https://k8s-prod.example.com:6443" {
		t.Fatalf("unexpected server: %s", parsed.Server)
	}
	if string(parsed.CACertPEM) != "FAKE-CA-CERT" || string(parsed.ClientCertPEM) != "FAKE-CLIENT-CERT" || string(parsed.ClientKeyPEM) != "FAKE-CLIENT-KEY" {
		t.Fatalf("certificate material mismatch")
	}

	jsonKC := `{
		"current-context": "tok-ctx",
		"clusters": [{"name": "c1", "cluster": {"server": "https://k8s-dev.example.com:6443", "insecure-skip-tls-verify": true}}],
		"contexts": [{"name": "tok-ctx", "context": {"cluster": "c1", "user": "u1", "namespace": "dev"}}],
		"users": [{"name": "u1", "user": {"token": "eyJhbGciOiJSUzI1NiJ9.dummy"}}]
	}`
	p2, err2 := ParseKubeconfig(jsonKC, "", "")
	if err2 != nil {
		t.Fatalf("unexpected JSON parse error: %v", err2)
	}
	if p2.AuthType != "token" || !p2.InsecureTLS || p2.BearerToken == "" {
		t.Fatalf("unexpected JSON parsed result: %+v", p2)
	}
}

func TestKubeconfigExecRejectedClearly(t *testing.T) {
	yamlKC := `
apiVersion: v1
kind: Config
current-context: eks
clusters:
- name: eks-c
  cluster:
    server: https://eks.example.com
contexts:
- name: eks
  context:
    cluster: eks-c
    user: eks-u
users:
- name: eks-u
  user:
    exec:
      apiVersion: client.authentication.k8s.io/v1beta1
      command: aws
`
	_, err := ParseKubeconfig(yamlKC, "", "")
	if err == nil {
		t.Fatal("expected error for exec plugin kubeconfig")
	}
	if !strings.Contains(err.Message, "exec") {
		t.Fatalf("expected clear exec message, got: %s", err.Message)
	}
}

func TestCrossOriginRedirectRejectedAndTokenNotLeaked(t *testing.T) {
	var leakedAuth string
	evil := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		leakedAuth = r.Header.Get("Authorization")
		w.WriteHeader(http.StatusOK)
	}))
	defer evil.Close()

	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, evil.URL+"/steal", http.StatusFound)
	}))
	defer origin.Close()

	client, err := NewClient(EndpointConfig{
		ServerURL:   origin.URL,
		BearerToken: "super-secret-k8s-token-123456",
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}
	_, apiErr := client.DoRaw(context.Background(), http.MethodGet, "/version", nil, "", nil, 1024)
	if apiErr == nil {
		t.Fatal("expected cross-origin redirect to be rejected")
	}
	if leakedAuth != "" {
		t.Fatalf("Authorization leaked to cross-origin server: %q", leakedAuth)
	}
}

func TestAuthErrorsRedactSecrets(t *testing.T) {
	token := "k8s-secret-token-abcdefg987654"
	privKey := "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0\n-----END PRIVATE KEY-----"
	raw := "prefix " + token + " Bearer " + token + " key=" + privKey + " suffix trailing data"
	redacted := RedactAndTruncate(raw, 40, token, privKey)
	if strings.Contains(redacted, "k8s-secret-token") || strings.Contains(redacted, "MIIEvg") {
		t.Fatalf("secret leaked after RedactAndTruncate: %q", redacted)
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"kind":"Status","status":"Failure","message":"invalid token ` + token + `","code":401}`))
	}))
	defer srv.Close()

	client, _ := NewClient(EndpointConfig{ServerURL: srv.URL, BearerToken: token, Timeout: 5 * time.Second})
	_, apiErr := client.DoRaw(context.Background(), http.MethodGet, "/api/v1/nodes", nil, "", nil, 4096)
	if apiErr == nil || apiErr.Code != ErrAuth {
		t.Fatalf("expected ErrAuth, got %+v", apiErr)
	}
	if strings.Contains(apiErr.Error(), token) {
		t.Fatalf("token leaked in error message: %s", apiErr.Error())
	}
}

func TestPathTraversalRejected(t *testing.T) {
	bad := []string{"", ".", "..", "a/b", `a\b`, "ns%2fbad", "bad\x00name", "a?b", strings.Repeat("a", 254)}
	for _, input := range bad {
		if _, err := EncodeSegment(input); err == nil {
			t.Errorf("expected EncodeSegment(%q) to fail", input)
		}
	}
	ok, err := EncodeSegment("kube-system")
	if err != nil || ok != "kube-system" {
		t.Fatalf("expected kube-system to pass, got %q, %v", ok, err)
	}
}

func TestSecretYAMLMasked(t *testing.T) {
	obj := map[string]any{
		"apiVersion": "v1",
		"kind":       "Secret",
		"metadata": map[string]any{
			"name":          "db-creds",
			"namespace":     "prod",
			"managedFields": []any{map[string]any{"manager": "kubectl"}},
		},
		"data": map[string]any{
			"password": "c3VwZXItc2VjcmV0",
		},
		"stringData": map[string]any{
			"apiKey": "plain-secret",
		},
	}
	StripManagedFields(obj)
	MaskSecretObject(obj)
	yml := MarshalYAML(obj)
	if strings.Contains(yml, "managedFields") {
		t.Fatalf("managedFields should be stripped: %s", yml)
	}
	if strings.Contains(yml, "c3VwZXItc2VjcmV0") || strings.Contains(yml, "plain-secret") {
		t.Fatalf("Secret value leaked in YAML: %s", yml)
	}
	if !strings.Contains(yml, "<REDACTED>") {
		t.Fatalf("expected <REDACTED> marker in Secret YAML: %s", yml)
	}
}

func TestTunnelPreservesTLSSNI(t *testing.T) {
	// Generate a self-signed cert valid for SAN "k8s-internal.example.local".
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "k8s-internal.example.local"},
		DNSNames:     []string{"k8s-internal.example.local"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyDER, _ := x509.MarshalECPrivateKey(key)
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER})
	tlsCert, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		t.Fatal(err)
	}

	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"major":"1","minor":"30","gitVersion":"v1.30.2","platform":"linux/amd64"}`))
	}))
	srv.TLS = &tls.Config{Certificates: []tls.Certificate{tlsCert}}
	srv.StartTLS()
	defer srv.Close()

	parsed, _ := url.Parse(srv.URL)
	host, portStr, _ := net.SplitHostPort(parsed.Host)
	var tunnelPort int
	for _, ch := range portStr {
		tunnelPort = tunnelPort*10 + int(ch-'0')
	}

	client, err := NewClient(EndpointConfig{
		ServerURL:   "https://k8s-internal.example.local:6443",
		TunnelHost:  host,
		TunnelPort:  tunnelPort,
		CACertPEM:   certPEM,
		InsecureTLS: false, // Must succeed strictly via preserved SNI!
		Timeout:     5 * time.Second,
	})
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}
	var ver VersionInfo
	if apiErr := client.DoJSON(context.Background(), http.MethodGet, "/version", nil, nil, &ver); apiErr != nil {
		t.Fatalf("tunnel TLS request failed: %v", apiErr)
	}
	if ver.GitVersion != "v1.30.2" {
		t.Fatalf("unexpected version: %+v", ver)
	}
}
