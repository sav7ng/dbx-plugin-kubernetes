package service

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"sync"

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
		var cpuUtil *int
		var memUtil *int
		for _, rawM := range getSlice(item, "spec", "metrics") {
			mm := asMap(rawM)
			mType := getString(mm, "type")
			if mType == "Resource" {
				rName := getString(mm, "resource", "name")
				if util := getInt(mm, "resource", "target", "averageUtilization"); util > 0 {
					u := util
					if strings.EqualFold(rName, "cpu") {
						cpuUtil = &u
					} else if strings.EqualFold(rName, "memory") {
						memUtil = &u
					}
					metrics = append(metrics, fmt.Sprintf("%s:%d%%", rName, util))
				} else if val := getString(mm, "resource", "target", "averageValue"); val != "" {
					metrics = append(metrics, fmt.Sprintf("%s:%s", rName, val))
				}
			} else if mType != "" {
				metrics = append(metrics, mType)
			}
		}
		out = append(out, k8s.HPASummary{
			Name:                    name,
			Namespace:               ns,
			TargetRef:               target,
			MinReplicas:             minRep,
			MaxReplicas:             getInt(item, "spec", "maxReplicas"),
			CurrentReplicas:         getInt(item, "status", "currentReplicas"),
			DesiredReplicas:         getInt(item, "status", "desiredReplicas"),
			CPUTargetUtilization:    cpuUtil,
			MemoryTargetUtilization: memUtil,
			MetricsSummary:          strings.Join(metrics, ", "),
			CreationTimestamp:       getString(item, "metadata", "creationTimestamp"),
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

func upsertResourceUtilizationMetric(metrics []any, resourceName string, avgUtil int) []any {
	target := map[string]any{
		"type":               "Utilization",
		"averageUtilization": avgUtil,
	}
	for i, raw := range metrics {
		mm := asMap(raw)
		if getString(mm, "type") != "Resource" {
			continue
		}
		rName := getString(mm, "resource", "name")
		if !strings.EqualFold(rName, resourceName) {
			continue
		}
		updated := make(map[string]any, len(mm))
		for k, v := range mm {
			updated[k] = v
		}
		resMap := asMap(mm["resource"])
		updatedRes := make(map[string]any, len(resMap))
		for k, v := range resMap {
			updatedRes[k] = v
		}
		updatedRes["name"] = rName
		updatedRes["target"] = target
		updated["resource"] = updatedRes
		metrics[i] = updated
		return metrics
	}
	return append(metrics, map[string]any{
		"type": "Resource",
		"resource": map[string]any{
			"name":   strings.ToLower(resourceName),
			"target": target,
		},
	})
}

func (s *Service) UpdateHPA(ctx context.Context, item k8s.HPAUpdateItem) (map[string]any, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(item.Namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(item.Name)
	if err != nil {
		return nil, err
	}
	if item.MinReplicas == nil && item.MaxReplicas == nil && item.CPUTargetUtilization == nil && item.MemoryTargetUtilization == nil {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "请至少指定一个要修改的 HPA 字段")
	}
	if item.MinReplicas != nil && (*item.MinReplicas < 1 || *item.MinReplicas > 200) {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "minReplicas 必须在 1 到 200 之间")
	}
	if item.MaxReplicas != nil && (*item.MaxReplicas < 1 || *item.MaxReplicas > 200) {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "maxReplicas 必须在 1 到 200 之间")
	}
	if item.MinReplicas != nil && item.MaxReplicas != nil && *item.MinReplicas > *item.MaxReplicas {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "minReplicas 不能大于 maxReplicas")
	}
	if item.CPUTargetUtilization != nil && (*item.CPUTargetUtilization < 1 || *item.CPUTargetUtilization > 1000) {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "CPU 目标利用率必须在 1% 到 1000% 之间")
	}
	if item.MemoryTargetUtilization != nil && (*item.MemoryTargetUtilization < 1 || *item.MemoryTargetUtilization > 1000) {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "Memory 目标利用率必须在 1% 到 1000% 之间")
	}

	apiPath := fmt.Sprintf("/apis/autoscaling/v2/namespaces/%s/horizontalpodautoscalers/%s", encNS, encName)
	specPatch := map[string]any{}
	if item.MinReplicas != nil {
		specPatch["minReplicas"] = *item.MinReplicas
	}
	if item.MaxReplicas != nil {
		specPatch["maxReplicas"] = *item.MaxReplicas
	}

	if item.CPUTargetUtilization != nil || item.MemoryTargetUtilization != nil {
		var cur map[string]any
		if gErr := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &cur); gErr != nil {
			return nil, gErr
		}
		effMin := getInt(cur, "spec", "minReplicas")
		if effMin == 0 {
			effMin = 1
		}
		effMax := getInt(cur, "spec", "maxReplicas")
		if item.MinReplicas != nil {
			effMin = *item.MinReplicas
		}
		if item.MaxReplicas != nil {
			effMax = *item.MaxReplicas
		}
		if effMax > 0 && effMin > effMax {
			return nil, k8s.NewError(k8s.ErrInvalidParams, fmt.Sprintf("minReplicas (%d) 不能大于 maxReplicas (%d)", effMin, effMax))
		}
		origMetrics := getSlice(cur, "spec", "metrics")
		metrics := make([]any, len(origMetrics))
		copy(metrics, origMetrics)
		if item.CPUTargetUtilization != nil {
			metrics = upsertResourceUtilizationMetric(metrics, "cpu", *item.CPUTargetUtilization)
		}
		if item.MemoryTargetUtilization != nil {
			metrics = upsertResourceUtilizationMetric(metrics, "memory", *item.MemoryTargetUtilization)
		}
		specPatch["metrics"] = metrics
	}

	var updated map[string]any
	if pErr := s.client.PatchJSON(ctx, apiPath, "application/merge-patch+json", map[string]any{"spec": specPatch}, nil, &updated); pErr != nil {
		return nil, pErr
	}
	minOut := getInt(updated, "spec", "minReplicas")
	if minOut == 0 && item.MinReplicas != nil {
		minOut = *item.MinReplicas
	}
	maxOut := getInt(updated, "spec", "maxReplicas")
	if maxOut == 0 && item.MaxReplicas != nil {
		maxOut = *item.MaxReplicas
	}
	return map[string]any{
		"success":     true,
		"namespace":   item.Namespace,
		"name":        item.Name,
		"minReplicas": minOut,
		"maxReplicas": maxOut,
	}, nil
}

func (s *Service) BatchUpdateHPAs(ctx context.Context, items []k8s.HPAUpdateItem) (*k8s.BatchOperationResult, *k8s.APIError) {
	if len(items) == 0 || len(items) > k8s.MaxLimit {
		return nil, k8s.NewError(k8s.ErrInvalidParams, fmt.Sprintf("批量修改 HPA 数量必须在 1 到 %d 之间", k8s.MaxLimit))
	}
	results := make([]k8s.BatchItemResult, len(items))
	sem := make(chan struct{}, 5)
	secrets := s.client.AllSecrets()
	var wg sync.WaitGroup
	for i, item := range items {
		wg.Add(1)
		go func(idx int, it k8s.HPAUpdateItem) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			detail, err := s.UpdateHPA(ctx, it)
			if err != nil {
				results[idx] = k8s.BatchItemResult{
					Kind:      "HorizontalPodAutoscaler",
					Namespace: it.Namespace,
					Name:      it.Name,
					Success:   false,
					Message:   k8s.Redact(err.Error(), secrets...),
				}
				return
			}
			results[idx] = k8s.BatchItemResult{
				Kind:      "HorizontalPodAutoscaler",
				Namespace: it.Namespace,
				Name:      it.Name,
				Success:   true,
				Detail:    detail,
			}
		}(i, item)
	}
	wg.Wait()
	succeeded := 0
	for _, r := range results {
		if r.Success {
			succeeded++
		}
	}
	return &k8s.BatchOperationResult{
		Total:     len(results),
		Succeeded: succeeded,
		Failed:    len(results) - succeeded,
		Results:   results,
	}, nil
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
