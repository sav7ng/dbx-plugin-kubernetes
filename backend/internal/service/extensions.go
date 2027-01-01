package service

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

const maxHelmReleaseDecodedBytes = 4 * 1024 * 1024 // 4MB zip-bomb protection

func (s *Service) ListCRDs(ctx context.Context, keyword string) ([]k8s.CRDSummary, *k8s.APIError) {
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, "/apis/apiextensions.k8s.io/v1/customresourcedefinitions", nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.CRDSummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		group := getString(item, "spec", "group")
		kind := getString(item, "spec", "names", "kind")
		plural := getString(item, "spec", "names", "plural")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(kind), kw) && !strings.Contains(strings.ToLower(group), kw) {
			continue
		}
		versions := make([]string, 0)
		preferredVer := ""
		for _, rawV := range getSlice(item, "spec", "versions") {
			vm := asMap(rawV)
			vName := getString(vm, "name")
			if vName == "" {
				continue
			}
			versions = append(versions, vName)
			if getBool(vm, "storage") {
				preferredVer = vName
			} else if preferredVer == "" && getBool(vm, "served") {
				preferredVer = vName
			}
		}
		if preferredVer == "" && len(versions) > 0 {
			preferredVer = versions[0]
		}
		out = append(out, k8s.CRDSummary{
			Name:              name,
			Group:             group,
			Kind:              kind,
			Plural:            plural,
			Scope:             getString(item, "spec", "scope"),
			Version:           preferredVer,
			Versions:          versions,
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *Service) ListCustomResources(ctx context.Context, group, version, plural, namespace, keyword string, limit int) ([]k8s.CustomResourceItem, *k8s.APIError) {
	encGroup, err := k8s.EncodeSegment(group)
	if err != nil {
		return nil, err
	}
	encVer, err := k8s.EncodeSegment(version)
	if err != nil {
		return nil, err
	}
	encPlural, err := k8s.EncodeSegment(plural)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("/apis/%s/%s/%s", encGroup, encVer, encPlural)
	if ns := strings.TrimSpace(namespace); ns != "" && !strings.EqualFold(ns, "_all") && !strings.EqualFold(ns, "all") {
		encNS, err := k8s.EncodeSegment(ns)
		if err != nil {
			return nil, err
		}
		apiPath = fmt.Sprintf("/apis/%s/%s/namespaces/%s/%s", encGroup, encVer, encNS, encPlural)
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, apiPath, nil, limit, &list); err != nil {
		return nil, err
	}
	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.CustomResourceItem, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		statusSum := getString(item, "status", "phase")
		if statusSum == "" {
			statusSum = getString(item, "status", "state")
		}
		if statusSum == "" {
			if conds := getSlice(item, "status", "conditions"); len(conds) > 0 {
				c := asMap(conds[0])
				statusSum = strings.TrimSpace(getString(c, "type") + "=" + getString(c, "status"))
			}
		}
		out = append(out, k8s.CustomResourceItem{
			Name:              name,
			Namespace:         ns,
			Kind:              getString(item, "kind"),
			APIVersion:        getString(item, "apiVersion"),
			StatusSummary:     statusSum,
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

func (s *Service) GetCustomResourceManifest(ctx context.Context, group, version, plural, namespace, name string, includeManagedFields bool) (*k8s.ResourceManifestResult, *k8s.APIError) {
	encGroup, err := k8s.EncodeSegment(group)
	if err != nil {
		return nil, err
	}
	encVer, err := k8s.EncodeSegment(version)
	if err != nil {
		return nil, err
	}
	encPlural, err := k8s.EncodeSegment(plural)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("/apis/%s/%s/%s/%s", encGroup, encVer, encPlural, encName)
	if ns := strings.TrimSpace(namespace); ns != "" {
		encNS, err := k8s.EncodeSegment(ns)
		if err != nil {
			return nil, err
		}
		apiPath = fmt.Sprintf("/apis/%s/%s/namespaces/%s/%s/%s", encGroup, encVer, encNS, encPlural, encName)
	}
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &obj); err != nil {
		return nil, err
	}
	if !includeManagedFields {
		k8s.StripManagedFields(obj)
	}
	return &k8s.ResourceManifestResult{
		Kind:            getString(obj, "kind"),
		Namespace:       namespace,
		Name:            name,
		ResourceVersion: getString(obj, "metadata", "resourceVersion"),
		YAML:            k8s.MarshalYAML(obj),
	}, nil
}

// --- Helm v3 Release Storage Decoder (Read-Only, Redacted) ---

type helmStorageRelease struct {
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Version   int    `json:"version"`
	Info      struct {
		Status       string `json:"status"`
		Description  string `json:"description"`
		Notes        string `json:"notes"`
		LastDeployed string `json:"last_deployed"`
	} `json:"info"`
	Chart struct {
		Metadata struct {
			Name       string `json:"name"`
			Version    string `json:"version"`
			AppVersion string `json:"appVersion"`
		} `json:"metadata"`
	} `json:"chart"`
	Config   map[string]any `json:"config"`
	Manifest string         `json:"manifest"`
}

// decodeHelmReleaseSecret decodes Kubernetes Secret.data.release (base64 -> base64 -> gzip -> JSON).
// Enforces a 4MB decompression limit to prevent zip-bomb DoS.
func decodeHelmReleaseSecret(b64FromSecret string) (*helmStorageRelease, error) {
	if b64FromSecret == "" {
		return nil, fmt.Errorf("empty release payload")
	}
	// Note: Kubernetes API already returns Secret.data as base64. Helm v3 stores base64(gzip(json)) inside the Secret.
	firstPass, err := base64.StdEncoding.DecodeString(b64FromSecret)
	if err != nil {
		return nil, fmt.Errorf("outer base64 decode failed: %w", err)
	}
	compressed, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(firstPass)))
	if err != nil {
		// Some fixtures/tools encode single base64 + gzip.
		compressed = firstPass
	}
	gr, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		return nil, fmt.Errorf("gzip reader failed: %w", err)
	}
	defer gr.Close()

	decoded, err := io.ReadAll(io.LimitReader(gr, maxHelmReleaseDecodedBytes+1))
	if err != nil {
		return nil, fmt.Errorf("gzip decompress failed: %w", err)
	}
	if len(decoded) > maxHelmReleaseDecodedBytes {
		return nil, fmt.Errorf("helm release exceeds 4MB safety limit")
	}
	var rel helmStorageRelease
	if err := json.Unmarshal(decoded, &rel); err != nil {
		return nil, fmt.Errorf("helm release JSON decode failed: %w", err)
	}
	return &rel, nil
}

func (s *Service) ListHelmReleases(ctx context.Context, namespace, keyword string) ([]k8s.HelmReleaseSummary, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "secrets")
	if err != nil {
		return nil, err
	}
	q := url.Values{"labelSelector": {"owner=helm"}}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, q, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}

	type releaseGroup struct {
		latest k8s.HelmReleaseSummary
		count  int
	}
	groups := map[string]*releaseGroup{}
	kw := strings.ToLower(strings.TrimSpace(keyword))

	for _, item := range list.Items {
		if getString(item, "type") != "helm.sh/release.v1" {
			continue
		}
		rawB64 := getString(item, "data", "release")
		rel, dErr := decodeHelmReleaseSecret(rawB64)
		if dErr != nil {
			continue
		}
		ns := rel.Namespace
		if ns == "" {
			ns = getString(item, "metadata", "namespace")
		}
		if kw != "" && !strings.Contains(strings.ToLower(rel.Name), kw) && !strings.Contains(strings.ToLower(rel.Chart.Metadata.Name), kw) {
			continue
		}
		summary := k8s.HelmReleaseSummary{
			Name:         rel.Name,
			Namespace:    ns,
			Revision:     rel.Version,
			Status:       rel.Info.Status,
			Chart:        rel.Chart.Metadata.Name,
			ChartVersion: rel.Chart.Metadata.Version,
			AppVersion:   rel.Chart.Metadata.AppVersion,
			Description:  k8s.RedactAndTruncate(rel.Info.Description, 200, s.client.AllSecrets()...),
			LastDeployed: rel.Info.LastDeployed,
		}
		key := ns + "/" + rel.Name
		if g, ok := groups[key]; ok {
			g.count++
			if summary.Revision >= g.latest.Revision {
				g.latest = summary
			}
		} else {
			groups[key] = &releaseGroup{latest: summary, count: 1}
		}
	}

	out := make([]k8s.HelmReleaseSummary, 0, len(groups))
	for _, g := range groups {
		sItem := g.latest
		sItem.RevisionCount = g.count
		out = append(out, sItem)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

func (s *Service) GetHelmRelease(ctx context.Context, namespace, name string) (*k8s.HelmReleaseDetail, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	trimmedName := strings.TrimSpace(name)
	if _, err := k8s.EncodeSegment(trimmedName); err != nil {
		return nil, err
	}
	if strings.ContainsAny(trimmedName, ",=! \t\r\n()") {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "Helm Release 名称包含非法字符")
	}
	q := url.Values{"labelSelector": {"owner=helm,name=" + trimmedName}}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, fmt.Sprintf("/api/v1/namespaces/%s/secrets", encNS), q, 50, &list); err != nil {
		return nil, err
	}

	decoded := make([]*helmStorageRelease, 0)
	for _, item := range list.Items {
		if getString(item, "type") != "helm.sh/release.v1" {
			continue
		}
		rel, dErr := decodeHelmReleaseSecret(getString(item, "data", "release"))
		if dErr != nil {
			continue
		}
		if rel.Name != trimmedName {
			continue
		}
		decoded = append(decoded, rel)
	}
	if len(decoded) == 0 {
		return nil, k8s.NewError(k8s.ErrNotFound, fmt.Sprintf("未找到 Helm Release: %s/%s", namespace, trimmedName))
	}
	sort.Slice(decoded, func(i, j int) bool { return decoded[i].Version > decoded[j].Version })

	latest := decoded[0]
	revisions := make([]k8s.HelmRevisionItem, 0, len(decoded))
	for _, r := range decoded {
		revisions = append(revisions, k8s.HelmRevisionItem{
			Revision:     r.Version,
			Status:       r.Info.Status,
			Chart:        r.Chart.Metadata.Name + "-" + r.Chart.Metadata.Version,
			AppVersion:   r.Chart.Metadata.AppVersion,
			Description:  k8s.RedactAndTruncate(r.Info.Description, 200, s.client.AllSecrets()...),
			LastDeployed: r.Info.LastDeployed,
		})
	}

	redactedValues := redactHelmValues(latest.Config)
	valuesYAML := "# (empty user-supplied values)\n"
	if len(redactedValues) > 0 {
		valuesYAML = k8s.MarshalYAML(redactedValues)
	}

	return &k8s.HelmReleaseDetail{
		HelmReleaseSummary: k8s.HelmReleaseSummary{
			Name:          latest.Name,
			Namespace:     namespace,
			Revision:      latest.Version,
			RevisionCount: len(decoded),
			Status:        latest.Info.Status,
			Chart:         latest.Chart.Metadata.Name,
			ChartVersion:  latest.Chart.Metadata.Version,
			AppVersion:    latest.Chart.Metadata.AppVersion,
			Description:   k8s.RedactAndTruncate(latest.Info.Description, 200, s.client.AllSecrets()...),
			LastDeployed:  latest.Info.LastDeployed,
		},
		Notes:      k8s.RedactAndTruncate(latest.Info.Notes, 16384, s.client.AllSecrets()...),
		ValuesYAML: valuesYAML,
		Revisions:  revisions,
		Resources:  extractManifestResourceIndex(latest.Manifest),
	}, nil
}

var sensitiveHelmKeys = []string{
	"password", "passwd", "secret", "token", "apikey", "api_key", "privatekey", "private_key", "credential", "cert", "tls",
}

func isSensitiveKey(k string) bool {
	lk := strings.ToLower(k)
	for _, sub := range sensitiveHelmKeys {
		if strings.Contains(lk, sub) {
			return true
		}
	}
	return false
}

func redactHelmValues(m map[string]any) map[string]any {
	if len(m) == 0 {
		return nil
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		if isSensitiveKey(k) {
			out[k] = "<REDACTED>"
			continue
		}
		switch sub := v.(type) {
		case map[string]any:
			out[k] = redactHelmValues(sub)
		case []any:
			arr := make([]any, len(sub))
			for i, elem := range sub {
				if em, ok := elem.(map[string]any); ok {
					arr[i] = redactHelmValues(em)
				} else {
					arr[i] = elem
				}
			}
			out[k] = arr
		default:
			out[k] = v
		}
	}
	return out
}

// extractManifestResourceIndex parses ONLY { apiVersion, kind, namespace, name } from Helm YAML docs.
// Never returns raw Secret manifests or arbitrary values.
func extractManifestResourceIndex(manifest string) []k8s.HelmResourceRef {
	if strings.TrimSpace(manifest) == "" {
		return []k8s.HelmResourceRef{}
	}
	docs := strings.Split(strings.ReplaceAll(manifest, "\r\n", "\n"), "\n---")
	out := make([]k8s.HelmResourceRef, 0)
	for _, doc := range docs {
		var ref k8s.HelmResourceRef
		inMeta := false
		for _, rawLine := range strings.Split(doc, "\n") {
			trimmed := strings.TrimSpace(rawLine)
			if trimmed == "" || strings.HasPrefix(trimmed, "#") || trimmed == "---" {
				continue
			}
			indent := 0
			for _, ch := range rawLine {
				if ch == ' ' {
					indent++
				} else {
					break
				}
			}
			if indent == 0 {
				inMeta = false
				if strings.HasPrefix(trimmed, "apiVersion:") {
					ref.APIVersion = strings.Trim(strings.TrimSpace(strings.TrimPrefix(trimmed, "apiVersion:")), `"'`)
				} else if strings.HasPrefix(trimmed, "kind:") {
					ref.Kind = strings.Trim(strings.TrimSpace(strings.TrimPrefix(trimmed, "kind:")), `"'`)
				} else if trimmed == "metadata:" {
					inMeta = true
				}
			} else if inMeta && indent <= 4 {
				if strings.HasPrefix(trimmed, "name:") && ref.Name == "" {
					ref.Name = strings.Trim(strings.TrimSpace(strings.TrimPrefix(trimmed, "name:")), `"'`)
				} else if strings.HasPrefix(trimmed, "namespace:") && ref.Namespace == "" {
					ref.Namespace = strings.Trim(strings.TrimSpace(strings.TrimPrefix(trimmed, "namespace:")), `"'`)
				}
			}
		}
		if ref.Kind != "" && ref.Name != "" {
			out = append(out, ref)
		}
	}
	return out
}
