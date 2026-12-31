package service

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

type resourceRoute struct {
	base       string
	plural     string
	canonical  string
	namespaced bool
}

func resolveResourceRoute(kind string) (resourceRoute, *k8s.APIError) {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "node", "nodes":
		return resourceRoute{"/api/v1", "nodes", "Node", false}, nil
	case "namespace", "namespaces", "ns":
		return resourceRoute{"/api/v1", "namespaces", "Namespace", false}, nil
	case "pod", "pods":
		return resourceRoute{"/api/v1", "pods", "Pod", true}, nil
	case "deployment", "deployments", "deploy":
		return resourceRoute{"/apis/apps/v1", "deployments", "Deployment", true}, nil
	case "statefulset", "statefulsets", "sts":
		return resourceRoute{"/apis/apps/v1", "statefulsets", "StatefulSet", true}, nil
	case "daemonset", "daemonsets", "ds":
		return resourceRoute{"/apis/apps/v1", "daemonsets", "DaemonSet", true}, nil
	case "replicaset", "replicasets", "rs":
		return resourceRoute{"/apis/apps/v1", "replicasets", "ReplicaSet", true}, nil
	case "job", "jobs":
		return resourceRoute{"/apis/batch/v1", "jobs", "Job", true}, nil
	case "cronjob", "cronjobs", "cj":
		return resourceRoute{"/apis/batch/v1", "cronjobs", "CronJob", true}, nil
	case "service", "services", "svc":
		return resourceRoute{"/api/v1", "services", "Service", true}, nil
	case "endpoints":
		return resourceRoute{"/api/v1", "endpoints", "Endpoints", true}, nil
	case "ingress", "ingresses", "ing":
		return resourceRoute{"/apis/networking.k8s.io/v1", "ingresses", "Ingress", true}, nil
	case "configmap", "configmaps", "cm":
		return resourceRoute{"/api/v1", "configmaps", "ConfigMap", true}, nil
	case "secret", "secrets":
		return resourceRoute{"/api/v1", "secrets", "Secret", true}, nil
	case "persistentvolumeclaim", "persistentvolumeclaims", "pvc":
		return resourceRoute{"/api/v1", "persistentvolumeclaims", "PersistentVolumeClaim", true}, nil
	case "persistentvolume", "persistentvolumes", "pv":
		return resourceRoute{"/api/v1", "persistentvolumes", "PersistentVolume", false}, nil
	case "storageclass", "storageclasses", "sc":
		return resourceRoute{"/apis/storage.k8s.io/v1", "storageclasses", "StorageClass", false}, nil
	case "horizontalpodautoscaler", "horizontalpodautoscalers", "hpa":
		return resourceRoute{"/apis/autoscaling/v2", "horizontalpodautoscalers", "HorizontalPodAutoscaler", true}, nil
	case "networkpolicy", "networkpolicies", "netpol":
		return resourceRoute{"/apis/networking.k8s.io/v1", "networkpolicies", "NetworkPolicy", true}, nil
	case "resourcequota", "resourcequotas", "quota":
		return resourceRoute{"/api/v1", "resourcequotas", "ResourceQuota", true}, nil
	case "serviceaccount", "serviceaccounts", "sa":
		return resourceRoute{"/api/v1", "serviceaccounts", "ServiceAccount", true}, nil
	case "role", "roles":
		return resourceRoute{"/apis/rbac.authorization.k8s.io/v1", "roles", "Role", true}, nil
	case "rolebinding", "rolebindings":
		return resourceRoute{"/apis/rbac.authorization.k8s.io/v1", "rolebindings", "RoleBinding", true}, nil
	case "clusterrole", "clusterroles":
		return resourceRoute{"/apis/rbac.authorization.k8s.io/v1", "clusterroles", "ClusterRole", false}, nil
	case "clusterrolebinding", "clusterrolebindings":
		return resourceRoute{"/apis/rbac.authorization.k8s.io/v1", "clusterrolebindings", "ClusterRoleBinding", false}, nil
	default:
		return resourceRoute{}, k8s.NewError(k8s.ErrInvalidParams, "不支持的资源类型："+kind)
	}
}

func (s *Service) GetResourceManifest(ctx context.Context, kind, namespace, name string, includeManagedFields, maskSecrets bool) (*k8s.ResourceManifestResult, *k8s.APIError) {
	route, err := resolveResourceRoute(kind)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var apiPath string
	if route.namespaced {
		encNS, err := k8s.EncodeSegment(namespace)
		if err != nil {
			return nil, err
		}
		apiPath = fmt.Sprintf("%s/namespaces/%s/%s/%s", route.base, encNS, route.plural, encName)
	} else {
		apiPath = fmt.Sprintf("%s/%s/%s", route.base, route.plural, encName)
	}
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &obj); err != nil {
		return nil, err
	}
	rv := getString(obj, "metadata", "resourceVersion")
	if !includeManagedFields {
		k8s.StripManagedFields(obj)
	}
	masked := false
	if maskSecrets && route.canonical == "Secret" {
		k8s.MaskSecretObject(obj)
		masked = true
	}
	return &k8s.ResourceManifestResult{
		Kind:            route.canonical,
		Namespace:       namespace,
		Name:            name,
		ResourceVersion: rv,
		YAML:            k8s.MarshalYAML(obj),
		Masked:          masked,
		Raw:             obj,
	}, nil
}

func (s *Service) ApplyResourceManifest(ctx context.Context, kind, namespace, name string, manifest map[string]any, dryRun bool) (map[string]any, *k8s.APIError) {
	route, err := resolveResourceRoute(kind)
	if err != nil {
		return nil, err
	}
	if route.canonical == "Secret" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "出于安全策略，不支持通过通用 YAML Apply 覆盖 Secret")
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	if manifest == nil {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "YAML 资源对象不能为空")
	}
	var apiPath string
	if route.namespaced {
		encNS, err := k8s.EncodeSegment(namespace)
		if err != nil {
			return nil, err
		}
		apiPath = fmt.Sprintf("%s/namespaces/%s/%s/%s", route.base, encNS, route.plural, encName)
	} else {
		apiPath = fmt.Sprintf("%s/%s/%s", route.base, route.plural, encName)
	}
	if mName := getString(manifest, "metadata", "name"); mName != "" && mName != name {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "metadata.name 与目标资源名称不一致")
	}
	q := url.Values{}
	if dryRun {
		q.Set("dryRun", "All")
	}
	var updated map[string]any
	if err := s.client.DoJSON(ctx, http.MethodPut, apiPath, q, manifest, &updated); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":         true,
		"kind":            route.canonical,
		"namespace":       namespace,
		"name":            name,
		"dryRun":          dryRun,
		"resourceVersion": getString(updated, "metadata", "resourceVersion"),
	}, nil
}

// CreateResourceManifest creates a Kubernetes resource from a parsed YAML object with allowlist & optional dryRun.
func (s *Service) CreateResourceManifest(ctx context.Context, manifest map[string]any, defaultNamespace string, dryRun bool) (map[string]any, *k8s.APIError) {
	if manifest == nil {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "YAML 资源对象不能为空")
	}
	kind := strings.TrimSpace(getString(manifest, "kind"))
	if kind == "" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "YAML 缺少 kind 字段")
	}
	route, err := resolveResourceRoute(kind)
	if err != nil {
		return nil, err
	}
	if route.canonical == "Secret" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "出于安全策略，不支持通过通用 YAML 新建 Secret")
	}
	name := strings.TrimSpace(getString(manifest, "metadata", "name"))
	if _, err := k8s.EncodeSegment(name); err != nil {
		return nil, err
	}
	ns := strings.TrimSpace(getString(manifest, "metadata", "namespace"))
	var apiPath string
	if route.namespaced {
		if ns == "" {
			ns = strings.TrimSpace(defaultNamespace)
		}
		if ns == "" {
			ns = "default"
		}
		encNS, err := k8s.EncodeSegment(ns)
		if err != nil {
			return nil, err
		}
		apiPath = fmt.Sprintf("%s/namespaces/%s/%s", route.base, encNS, route.plural)
	} else {
		apiPath = fmt.Sprintf("%s/%s", route.base, route.plural)
	}
	q := url.Values{}
	if dryRun {
		q.Set("dryRun", "All")
	}
	var created map[string]any
	if err := s.client.DoJSON(ctx, http.MethodPost, apiPath, q, manifest, &created); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":         true,
		"kind":            route.canonical,
		"namespace":       ns,
		"name":            name,
		"dryRun":          dryRun,
		"resourceVersion": getString(created, "metadata", "resourceVersion"),
	}, nil
}
