package service

import (
	"context"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func (s *Service) ListConfigMaps(ctx context.Context, namespace, keyword string) ([]k8s.ConfigMapSummary, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "configmaps")
	if err != nil {
		return nil, err
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.ConfigMapSummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		data := getStringMap(item, "data")
		keys := make([]string, 0, len(data))
		for k := range data {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		out = append(out, k8s.ConfigMapSummary{
			Name:              name,
			Namespace:         ns,
			KeyCount:          len(keys),
			Keys:              keys,
			Immutable:         getBool(item, "immutable"),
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

func (s *Service) GetConfigMap(ctx context.Context, namespace, name string) (*k8s.ConfigMapDetail, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/api/v1/namespaces/%s/configmaps/%s", encNS, encName), nil, nil, &obj); err != nil {
		return nil, err
	}
	data := getStringMap(obj, "data")
	if data == nil {
		data = map[string]string{}
	}
	return &k8s.ConfigMapDetail{
		Name:              getString(obj, "metadata", "name"),
		Namespace:         getString(obj, "metadata", "namespace"),
		Data:              data,
		Labels:            getStringMap(obj, "metadata", "labels"),
		Immutable:         getBool(obj, "immutable"),
		ResourceVersion:   getString(obj, "metadata", "resourceVersion"),
		CreationTimestamp: getString(obj, "metadata", "creationTimestamp"),
	}, nil
}

func (s *Service) UpdateConfigMap(ctx context.Context, namespace, name string, data map[string]string) (*k8s.ConfigMapDetail, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("/api/v1/namespaces/%s/configmaps/%s", encNS, encName)
	var cur map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &cur); err != nil {
		return nil, err
	}
	cur["data"] = data
	var updated map[string]any
	if err := s.client.DoJSON(ctx, http.MethodPut, apiPath, nil, cur, &updated); err != nil {
		return nil, err
	}
	return &k8s.ConfigMapDetail{
		Name:              getString(updated, "metadata", "name"),
		Namespace:         getString(updated, "metadata", "namespace"),
		Data:              getStringMap(updated, "data"),
		Labels:            getStringMap(updated, "metadata", "labels"),
		ResourceVersion:   getString(updated, "metadata", "resourceVersion"),
		CreationTimestamp: getString(updated, "metadata", "creationTimestamp"),
	}, nil
}

func (s *Service) CreateConfigMap(ctx context.Context, namespace, name string, data map[string]string) (*k8s.ConfigMapDetail, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	if _, err := k8s.EncodeSegment(name); err != nil {
		return nil, err
	}
	if data == nil {
		data = map[string]string{}
	}
	body := map[string]any{
		"apiVersion": "v1",
		"kind":       "ConfigMap",
		"metadata": map[string]any{
			"name":      name,
			"namespace": namespace,
		},
		"data": data,
	}
	var created map[string]any
	if err := s.client.DoJSON(ctx, http.MethodPost, "/api/v1/namespaces/"+encNS+"/configmaps", nil, body, &created); err != nil {
		return nil, err
	}
	return &k8s.ConfigMapDetail{
		Name:              getString(created, "metadata", "name"),
		Namespace:         getString(created, "metadata", "namespace"),
		Data:              getStringMap(created, "data"),
		Labels:            getStringMap(created, "metadata", "labels"),
		ResourceVersion:   getString(created, "metadata", "resourceVersion"),
		CreationTimestamp: getString(created, "metadata", "creationTimestamp"),
	}, nil
}

// parseTLSCertInfo extracts non-secret X.509 expiry metadata from tls.crt (NEVER touches tls.key).
func parseTLSCertInfo(b64Cert string) (expiry string, daysRemaining *int, expired bool, subject string, dnsNames []string) {
	if strings.TrimSpace(b64Cert) == "" {
		return "", nil, false, "", nil
	}
	pemBytes, err := base64.StdEncoding.DecodeString(strings.TrimSpace(b64Cert))
	if err != nil {
		return "", nil, false, "", nil
	}
	block, _ := pem.Decode(pemBytes)
	if block == nil {
		return "", nil, false, "", nil
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return "", nil, false, "", nil
	}
	days := int(time.Until(cert.NotAfter).Hours() / 24)
	return cert.NotAfter.UTC().Format(time.RFC3339), &days, time.Now().After(cert.NotAfter), cert.Subject.CommonName, cert.DNSNames
}

// ListSecrets returns metadata and key names ONLY. Secret values are never included.
func (s *Service) ListSecrets(ctx context.Context, namespace, keyword string) ([]k8s.SecretSummary, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "secrets")
	if err != nil {
		return nil, err
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.SecretSummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		data := getMap(item, "data")
		keys := make([]string, 0, len(data))
		for k := range data {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		summary := k8s.SecretSummary{
			Name:              name,
			Namespace:         ns,
			Type:              getString(item, "type"),
			KeyCount:          len(keys),
			Keys:              keys,
			Immutable:         getBool(item, "immutable"),
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		}
		if rawCrt, ok := data["tls.crt"].(string); ok && rawCrt != "" {
			exp, days, expired, subj, dns := parseTLSCertInfo(rawCrt)
			summary.TLSCertExpiry = exp
			summary.TLSDaysRemaining = days
			summary.TLSExpired = expired
			summary.TLSSubject = subj
			summary.TLSDNSNames = dns
		}
		out = append(out, summary)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

// GetSecret is Workbench-only for on-demand masked display. It is NEVER registered as an MCP tool.
func (s *Service) GetSecret(ctx context.Context, namespace, name string) (*k8s.SecretDetail, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/api/v1/namespaces/%s/secrets/%s", encNS, encName), nil, nil, &obj); err != nil {
		return nil, err
	}
	data := getStringMap(obj, "data")
	if data == nil {
		data = map[string]string{}
	}
	det := &k8s.SecretDetail{
		Name:              getString(obj, "metadata", "name"),
		Namespace:         getString(obj, "metadata", "namespace"),
		Type:              getString(obj, "type"),
		Data:              data,
		Immutable:         getBool(obj, "immutable"),
		CreationTimestamp: getString(obj, "metadata", "creationTimestamp"),
	}
	if rawCrt, ok := data["tls.crt"]; ok && rawCrt != "" {
		exp, days, expired, subj, dns := parseTLSCertInfo(rawCrt)
		det.TLSCertExpiry = exp
		det.TLSDaysRemaining = days
		det.TLSExpired = expired
		det.TLSSubject = subj
		det.TLSDNSNames = dns
	}
	return det, nil
}

func (s *Service) ListStorage(ctx context.Context, kind, namespace string) (any, *k8s.APIError) {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "", "pvc", "persistentvolumeclaim", "persistentvolumeclaims":
		path, err := namespacedPath("/api/v1", namespace, "persistentvolumeclaims")
		if err != nil {
			return nil, err
		}
		var list struct {
			Items []map[string]any `json:"items"`
		}
		if err := s.client.ListJSON(ctx, path, nil, k8s.MaxLimit, &list); err != nil {
			return nil, err
		}
		out := make([]k8s.PVCSummary, 0, len(list.Items))
		for _, item := range list.Items {
			modes := make([]string, 0)
			for _, rawM := range getSlice(item, "spec", "accessModes") {
				if str, ok := rawM.(string); ok {
					modes = append(modes, str)
				}
			}
			capStr := getString(item, "status", "capacity", "storage")
			if capStr == "" {
				capStr = getString(item, "spec", "resources", "requests", "storage")
			}
			out = append(out, k8s.PVCSummary{
				Name:              getString(item, "metadata", "name"),
				Namespace:         getString(item, "metadata", "namespace"),
				Status:            getString(item, "status", "phase"),
				Volume:            getString(item, "spec", "volumeName"),
				Capacity:          capStr,
				AccessModes:       modes,
				StorageClass:      getString(item, "spec", "storageClassName"),
				CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
			})
		}
		return out, nil

	case "pv", "persistentvolume", "persistentvolumes":
		var list struct {
			Items []map[string]any `json:"items"`
		}
		if err := s.client.ListJSON(ctx, "/api/v1/persistentvolumes", nil, k8s.MaxLimit, &list); err != nil {
			return nil, err
		}
		out := make([]k8s.PVSummary, 0, len(list.Items))
		for _, item := range list.Items {
			modes := make([]string, 0)
			for _, rawM := range getSlice(item, "spec", "accessModes") {
				if str, ok := rawM.(string); ok {
					modes = append(modes, str)
				}
			}
			claimRef := ""
			if cr := getMap(item, "spec", "claimRef"); cr != nil {
				claimRef = getString(cr, "namespace") + "/" + getString(cr, "name")
			}
			out = append(out, k8s.PVSummary{
				Name:              getString(item, "metadata", "name"),
				Status:            getString(item, "status", "phase"),
				Capacity:          getString(item, "spec", "capacity", "storage"),
				AccessModes:       modes,
				ReclaimPolicy:     getString(item, "spec", "persistentVolumeReclaimPolicy"),
				StorageClass:      getString(item, "spec", "storageClassName"),
				ClaimRef:          claimRef,
				CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
			})
		}
		return out, nil

	case "storageclass", "storageclasses", "sc":
		var list struct {
			Items []map[string]any `json:"items"`
		}
		if err := s.client.ListJSON(ctx, "/apis/storage.k8s.io/v1/storageclasses", nil, k8s.MaxLimit, &list); err != nil {
			return nil, err
		}
		out := make([]k8s.StorageClassSummary, 0, len(list.Items))
		for _, item := range list.Items {
			ann := getStringMap(item, "metadata", "annotations")
			isDef := ann["storageclass.kubernetes.io/is-default-class"] == "true" ||
				ann["storageclass.beta.kubernetes.io/is-default-class"] == "true"
			out = append(out, k8s.StorageClassSummary{
				Name:                 getString(item, "metadata", "name"),
				Provisioner:          getString(item, "provisioner"),
				ReclaimPolicy:        getString(item, "reclaimPolicy"),
				VolumeBindingMode:    getString(item, "volumeBindingMode"),
				AllowVolumeExpansion: getBool(item, "allowVolumeExpansion"),
				IsDefault:            isDef,
				CreationTimestamp:    getString(item, "metadata", "creationTimestamp"),
			})
		}
		return out, nil

	default:
		return nil, k8s.NewError(k8s.ErrInvalidParams, "不支持的存储资源类型："+kind)
	}
}
