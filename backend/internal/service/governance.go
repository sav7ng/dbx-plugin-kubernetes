package service

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func (s *Service) ListHPAs(ctx context.Context, namespace, keyword string) ([]k8s.HPASummary, *k8s.APIError) {
	path, err := namespacedPath("/apis/autoscaling/v2", namespace, "horizontalpodautoscalers")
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
	out := make([]k8s.HPASummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		target := getString(item, "spec", "scaleTargetRef", "kind") + "/" + getString(item, "spec", "scaleTargetRef", "name")
		minRep := getInt(item, "spec", "minReplicas")
		if minRep == 0 {
			minRep = 1
		}
		metrics := make([]string, 0)
		for _, rawM := range getSlice(item, "spec", "metrics") {
			mm := asMap(rawM)
			mType := getString(mm, "type")
			if mType == "Resource" {
				rName := getString(mm, "resource", "name")
				if util := getInt(mm, "resource", "target", "averageUtilization"); util > 0 {
					metrics = append(metrics, fmt.Sprintf("%s:%d%%", rName, util))
				} else if val := getString(mm, "resource", "target", "averageValue"); val != "" {
					metrics = append(metrics, fmt.Sprintf("%s:%s", rName, val))
				}
			} else if mType != "" {
				metrics = append(metrics, mType)
			}
		}
		out = append(out, k8s.HPASummary{
			Name:              name,
			Namespace:         ns,
			TargetRef:         target,
			MinReplicas:       minRep,
			MaxReplicas:       getInt(item, "spec", "maxReplicas"),
			CurrentReplicas:   getInt(item, "status", "currentReplicas"),
			DesiredReplicas:   getInt(item, "status", "desiredReplicas"),
			MetricsSummary:    strings.Join(metrics, ", "),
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

func (s *Service) ListNetworkPolicies(ctx context.Context, namespace, keyword string) ([]k8s.NetworkPolicySummary, *k8s.APIError) {
	path, err := namespacedPath("/apis/networking.k8s.io/v1", namespace, "networkpolicies")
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
	out := make([]k8s.NetworkPolicySummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		labels := getStringMap(item, "spec", "podSelector", "matchLabels")
		sel := "<all pods>"
		if len(labels) > 0 {
			parts := make([]string, 0, len(labels))
			for k, v := range labels {
				parts = append(parts, k+"="+v)
			}
			sort.Strings(parts)
			sel = strings.Join(parts, ",")
		}
		pTypes := make([]string, 0)
		for _, raw := range getSlice(item, "spec", "policyTypes") {
			if str, ok := raw.(string); ok {
				pTypes = append(pTypes, str)
			}
		}
		out = append(out, k8s.NetworkPolicySummary{
			Name:              name,
			Namespace:         ns,
			PodSelector:       sel,
			PolicyTypes:       pTypes,
			IngressRules:      len(getSlice(item, "spec", "ingress")),
			EgressRules:       len(getSlice(item, "spec", "egress")),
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

func (s *Service) ListQuotas(ctx context.Context, namespace string) ([]k8s.ResourceQuotaSummary, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "resourcequotas")
	if err != nil {
		return nil, err
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	out := make([]k8s.ResourceQuotaSummary, 0, len(list.Items))
	for _, item := range list.Items {
		hard := getStringMap(item, "status", "hard")
		if len(hard) == 0 {
			hard = getStringMap(item, "spec", "hard")
		}
		used := getStringMap(item, "status", "used")
		if used == nil {
			used = map[string]string{}
		}
		if hard == nil {
			hard = map[string]string{}
		}
		out = append(out, k8s.ResourceQuotaSummary{
			Name:              getString(item, "metadata", "name"),
			Namespace:         getString(item, "metadata", "namespace"),
			Hard:              hard,
			Used:              used,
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

func (s *Service) ListRBAC(ctx context.Context, kind, namespace, keyword string) ([]k8s.RBACItem, *k8s.APIError) {
	var apiPath, canonical string
	var err *k8s.APIError
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "", "serviceaccount", "serviceaccounts", "sa":
		canonical = "ServiceAccount"
		apiPath, err = namespacedPath("/api/v1", namespace, "serviceaccounts")
	case "role", "roles":
		canonical = "Role"
		apiPath, err = namespacedPath("/apis/rbac.authorization.k8s.io/v1", namespace, "roles")
	case "clusterrole", "clusterroles":
		canonical = "ClusterRole"
		apiPath = "/apis/rbac.authorization.k8s.io/v1/clusterroles"
	case "rolebinding", "rolebindings":
		canonical = "RoleBinding"
		apiPath, err = namespacedPath("/apis/rbac.authorization.k8s.io/v1", namespace, "rolebindings")
	case "clusterrolebinding", "clusterrolebindings":
		canonical = "ClusterRoleBinding"
		apiPath = "/apis/rbac.authorization.k8s.io/v1/clusterrolebindings"
	default:
		return nil, k8s.NewError(k8s.ErrInvalidParams, "不支持的 RBAC 资源类型："+kind)
	}
	if err != nil {
		return nil, err
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, apiPath, nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.RBACItem, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		ns := getString(item, "metadata", "namespace")
		if kw != "" && !strings.Contains(strings.ToLower(name), kw) && !strings.Contains(strings.ToLower(ns), kw) {
			continue
		}
		roleRef := ""
		if rr := getMap(item, "roleRef"); rr != nil {
			roleRef = getString(rr, "kind") + "/" + getString(rr, "name")
		}
		out = append(out, k8s.RBACItem{
			Kind:              canonical,
			Name:              name,
			Namespace:         ns,
			RoleRef:           roleRef,
			RuleCount:         len(getSlice(item, "rules")),
			SubjectCount:      len(getSlice(item, "subjects")),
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
