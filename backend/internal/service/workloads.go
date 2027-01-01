package service

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func workloadAPIBase(kind string) (base, plural, canonical string, err *k8s.APIError) {
	switch strings.ToLower(strings.TrimSpace(kind)) {
	case "deployment", "deployments", "deploy":
		return "/apis/apps/v1", "deployments", "Deployment", nil
	case "statefulset", "statefulsets", "sts":
		return "/apis/apps/v1", "statefulsets", "StatefulSet", nil
	case "daemonset", "daemonsets", "ds":
		return "/apis/apps/v1", "daemonsets", "DaemonSet", nil
	case "job", "jobs":
		return "/apis/batch/v1", "jobs", "Job", nil
	case "cronjob", "cronjobs", "cj":
		return "/apis/batch/v1", "cronjobs", "CronJob", nil
	default:
		return "", "", "", k8s.NewError(k8s.ErrInvalidParams, "不支持的工作负载类型："+kind)
	}
}

func (s *Service) ListWorkloads(ctx context.Context, kind, namespace, keyword string) ([]k8s.WorkloadSummary, *k8s.APIError) {
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	path, err := namespacedPath(base, namespace, plural)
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
	out := make([]k8s.WorkloadSummary, 0, len(list.Items))
	for _, item := range list.Items {
		ws := summarizeWorkload(canonical, item)
		if kw != "" && !strings.Contains(strings.ToLower(ws.Name), kw) && !strings.Contains(strings.ToLower(ws.Namespace), kw) {
			continue
		}
		out = append(out, ws)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

func summarizeWorkload(canonical string, item map[string]any) k8s.WorkloadSummary {
	labels := getStringMap(item, "metadata", "labels")
	annotations := getStringMap(item, "metadata", "annotations")
	layer := ""
	for _, candidate := range []string{
		annotations["k8s.kuboard.cn/layer"],
		labels["k8s.kuboard.cn/layer"],
		labels["app.kubernetes.io/part-of"],
		labels["tier"],
		labels["layer"],
	} {
		if trimmed := strings.TrimSpace(candidate); trimmed != "" {
			layer = trimmed
			break
		}
	}
	desc := strings.TrimSpace(annotations["k8s.kuboard.cn/displayName"])
	if desc == "" {
		desc = strings.TrimSpace(annotations["description"])
	}
	ws := k8s.WorkloadSummary{
		Kind:              canonical,
		Name:              getString(item, "metadata", "name"),
		Namespace:         getString(item, "metadata", "namespace"),
		Images:            extractTemplateImages(canonical, item),
		Containers:        extractTemplateContainers(canonical, item),
		Selector:          getStringMap(item, "spec", "selector", "matchLabels"),
		Layer:             layer,
		Description:       desc,
		Labels:            labels,
		Annotations:       annotations,
		CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
	}
	switch canonical {
	case "Deployment":
		ws.Desired = getInt(item, "spec", "replicas")
		if _, has := getMap(item, "spec")["replicas"]; !has {
			ws.Desired = 1
		}
		ws.Ready = getInt(item, "status", "readyReplicas")
		ws.Available = getInt(item, "status", "availableReplicas")
		ws.Updated = getInt(item, "status", "updatedReplicas")
		if ws.Desired == 0 {
			ws.Status = "Suspended"
		} else if ws.Ready >= ws.Desired && ws.Available >= ws.Desired && ws.Updated >= ws.Desired {
			ws.Status = "Healthy"
		} else if ws.Ready > 0 {
			ws.Status = "Progressing"
		} else {
			ws.Status = "Degraded"
		}
	case "StatefulSet":
		ws.Desired = getInt(item, "spec", "replicas")
		if _, has := getMap(item, "spec")["replicas"]; !has {
			ws.Desired = 1
		}
		ws.Ready = getInt(item, "status", "readyReplicas")
		ws.Available = getInt(item, "status", "availableReplicas")
		ws.Updated = getInt(item, "status", "updatedReplicas")
		if ws.Desired == 0 {
			ws.Status = "Suspended"
		} else if ws.Ready >= ws.Desired && ws.Updated >= ws.Desired {
			ws.Status = "Healthy"
		} else if ws.Ready > 0 {
			ws.Status = "Progressing"
		} else {
			ws.Status = "Degraded"
		}
	case "DaemonSet":
		ws.Desired = getInt(item, "status", "desiredNumberScheduled")
		ws.Ready = getInt(item, "status", "numberReady")
		ws.Available = getInt(item, "status", "numberAvailable")
		ws.Updated = getInt(item, "status", "updatedNumberScheduled")
		if ws.Desired == 0 || ws.Ready >= ws.Desired {
			ws.Status = "Healthy"
		} else if ws.Ready > 0 {
			ws.Status = "Progressing"
		} else {
			ws.Status = "Degraded"
		}
	case "Job":
		ws.Desired = getInt(item, "spec", "completions")
		if ws.Desired == 0 {
			ws.Desired = 1
		}
		ws.Active = getInt(item, "status", "active")
		ws.Succeeded = getInt(item, "status", "succeeded")
		ws.Failed = getInt(item, "status", "failed")
		ws.Ready = ws.Succeeded
		if ws.Succeeded >= ws.Desired {
			ws.Status = "Completed"
		} else if ws.Failed > 0 && ws.Active == 0 {
			ws.Status = "Failed"
		} else {
			ws.Status = "Progressing"
		}
	case "CronJob":
		ws.Schedule = getString(item, "spec", "schedule")
		ws.Suspend = getBool(item, "spec", "suspend")
		ws.LastScheduleTime = getString(item, "status", "lastScheduleTime")
		ws.Active = len(getSlice(item, "status", "active"))
		if ws.Suspend {
			ws.Status = "Suspended"
		} else {
			ws.Status = "Healthy"
		}
	}
	return ws
}

func extractTemplateImages(canonical string, item map[string]any) []string {
	var containers []any
	if canonical == "CronJob" {
		containers = getSlice(item, "spec", "jobTemplate", "spec", "template", "spec", "containers")
	} else {
		containers = getSlice(item, "spec", "template", "spec", "containers")
	}
	out := make([]string, 0, len(containers))
	for _, raw := range containers {
		if img := getString(asMap(raw), "image"); img != "" {
			out = append(out, img)
		}
	}
	return out
}

func extractTemplateContainers(canonical string, item map[string]any) []k8s.WorkloadContainerImage {
	var containers []any
	if canonical == "CronJob" {
		containers = getSlice(item, "spec", "jobTemplate", "spec", "template", "spec", "containers")
	} else {
		containers = getSlice(item, "spec", "template", "spec", "containers")
	}
	out := make([]k8s.WorkloadContainerImage, 0, len(containers))
	for _, raw := range containers {
		cm := asMap(raw)
		name := getString(cm, "name")
		img := getString(cm, "image")
		if name != "" || img != "" {
			out = append(out, k8s.WorkloadContainerImage{Name: name, Image: img})
		}
	}
	return out
}

func (s *Service) GetWorkload(ctx context.Context, kind, namespace, name string) (map[string]any, *k8s.APIError) {
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName)
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &obj); err != nil {
		return nil, err
	}
	summary := summarizeWorkload(canonical, obj)
	k8s.StripManagedFields(obj)

	var pods []k8s.PodSummary
	if len(summary.Selector) > 0 {
		parts := make([]string, 0, len(summary.Selector))
		for k, v := range summary.Selector {
			parts = append(parts, k+"="+v)
		}
		sort.Strings(parts)
		pods, _ = s.ListPods(ctx, namespace, "", "", strings.Join(parts, ","), 100)
	}

	revisions := make([]k8s.ReplicaSetRevision, 0)
	if canonical == "Deployment" {
		revisions = s.listDeploymentRevisions(ctx, namespace, name, summary.Selector)
	}

	allEvents, _ := s.ListEvents(ctx, namespace, "", 100)
	events := make([]k8s.EventItem, 0)
	for _, ev := range allEvents {
		if ev.ObjectName == name && strings.EqualFold(ev.ObjectKind, canonical) {
			events = append(events, ev)
		}
	}

	// Best-effort correlate Services, Ingresses, and matching HPA for Kuboard-style detail tabs.
	tmplLabels := getStringMap(obj, "spec", "template", "metadata", "labels")
	if canonical == "CronJob" {
		tmplLabels = getStringMap(obj, "spec", "jobTemplate", "spec", "template", "metadata", "labels")
	}
	if len(tmplLabels) == 0 {
		tmplLabels = summary.Selector
	}

	matchedServices := make([]k8s.ServiceSummary, 0)
	svcNameSet := map[string]bool{}
	if len(tmplLabels) > 0 {
		if allSvcs, sErr := s.ListServices(ctx, namespace, ""); sErr == nil {
			for _, svc := range allSvcs {
				if len(svc.Selector) == 0 {
					continue
				}
				match := true
				for k, v := range svc.Selector {
					if tmplLabels[k] != v {
						match = false
						break
					}
				}
				if match {
					matchedServices = append(matchedServices, svc)
					svcNameSet[svc.Name] = true
				}
			}
		}
	}

	matchedIngresses := make([]k8s.IngressSummary, 0)
	if len(svcNameSet) > 0 {
		if allIngs, iErr := s.ListIngresses(ctx, namespace, ""); iErr == nil {
			for _, ing := range allIngs {
				for _, rule := range ing.Rules {
					if svcNameSet[rule.Backend] {
						matchedIngresses = append(matchedIngresses, ing)
						break
					}
				}
			}
		}
	}

	var matchedHPA *k8s.HPASummary
	targetKey := canonical + "/" + name
	if allHPAs, hErr := s.ListHPAs(ctx, namespace, ""); hErr == nil {
		for i := range allHPAs {
			if strings.EqualFold(allHPAs[i].TargetRef, targetKey) {
				cp := allHPAs[i]
				matchedHPA = &cp
				break
			}
		}
	}

	return map[string]any{
		"summary":   summary,
		"object":    obj,
		"pods":      pods,
		"revisions": revisions,
		"events":    events,
		"services":  matchedServices,
		"ingresses": matchedIngresses,
		"hpa":       matchedHPA,
	}, nil
}

func (s *Service) listDeploymentRevisions(ctx context.Context, namespace, deployName string, selector map[string]string) []k8s.ReplicaSetRevision {
	if len(selector) == 0 {
		return nil
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil
	}
	parts := make([]string, 0, len(selector))
	for k, v := range selector {
		parts = append(parts, k+"="+v)
	}
	q := url.Values{"labelSelector": {strings.Join(parts, ",")}}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, "/apis/apps/v1/namespaces/"+encNS+"/replicasets", q, 50, &list); err != nil {
		return nil
	}
	out := make([]k8s.ReplicaSetRevision, 0)
	for _, rs := range list.Items {
		owned := false
		for _, rawRef := range getSlice(rs, "metadata", "ownerReferences") {
			ref := asMap(rawRef)
			if getString(ref, "kind") == "Deployment" && getString(ref, "name") == deployName {
				owned = true
				break
			}
		}
		if !owned {
			continue
		}
		revStr := getString(rs, "metadata", "annotations", "deployment.kubernetes.io/revision")
		rev, _ := strconv.ParseInt(revStr, 10, 64)
		imgs := make([]string, 0)
		for _, rawC := range getSlice(rs, "spec", "template", "spec", "containers") {
			if img := getString(asMap(rawC), "image"); img != "" {
				imgs = append(imgs, img)
			}
		}
		out = append(out, k8s.ReplicaSetRevision{
			Revision:          rev,
			Name:              getString(rs, "metadata", "name"),
			Images:            imgs,
			Replicas:          getInt(rs, "status", "replicas"),
			ReadyReplicas:     getInt(rs, "status", "readyReplicas"),
			CreationTimestamp: getString(rs, "metadata", "creationTimestamp"),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Revision > out[j].Revision })
	return out
}

func (s *Service) ScaleWorkload(ctx context.Context, kind, namespace, name string, replicas int) (map[string]any, *k8s.APIError) {
	if replicas < 0 || replicas > 200 {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "副本数必须在 0 到 200 之间")
	}
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	if canonical != "Deployment" && canonical != "StatefulSet" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "仅支持扩缩容 Deployment 或 StatefulSet")
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("%s/namespaces/%s/%s/%s/scale", base, encNS, plural, encName)
	patch := map[string]any{"spec": map[string]any{"replicas": replicas}}
	if err := s.client.PatchJSON(ctx, apiPath, "application/merge-patch+json", patch, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":   true,
		"kind":      canonical,
		"namespace": namespace,
		"name":      name,
		"replicas":  replicas,
	}, nil
}

func (s *Service) RestartWorkload(ctx context.Context, kind, namespace, name string) (map[string]any, *k8s.APIError) {
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	if canonical != "Deployment" && canonical != "StatefulSet" && canonical != "DaemonSet" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "仅支持滚动重启 Deployment、StatefulSet 或 DaemonSet")
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName)
	ts := time.Now().UTC().Format(time.RFC3339)
	patch := map[string]any{
		"spec": map[string]any{
			"template": map[string]any{
				"metadata": map[string]any{
					"annotations": map[string]any{
						"kubectl.kubernetes.io/restartedAt": ts,
					},
				},
			},
		},
	}
	if err := s.client.PatchJSON(ctx, apiPath, "application/strategic-merge-patch+json", patch, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":     true,
		"kind":        canonical,
		"namespace":   namespace,
		"name":        name,
		"restartedAt": ts,
	}, nil
}

func (s *Service) UpdateWorkloadImage(ctx context.Context, kind, namespace, name, containerName, image string) (map[string]any, *k8s.APIError) {
	img := strings.TrimSpace(image)
	if img == "" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "镜像地址不能为空")
	}
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	if canonical != "Deployment" && canonical != "StatefulSet" && canonical != "DaemonSet" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "仅支持更新 Deployment、StatefulSet 或 DaemonSet 的镜像")
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName)

	targetContainer := strings.TrimSpace(containerName)
	if targetContainer == "" {
		var cur map[string]any
		if err := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &cur); err != nil {
			return nil, err
		}
		containers := getSlice(cur, "spec", "template", "spec", "containers")
		if len(containers) == 0 {
			return nil, k8s.NewError(k8s.ErrInvalidParams, "未找到工作负载容器定义")
		}
		targetContainer = getString(asMap(containers[0]), "name")
	}

	patch := map[string]any{
		"spec": map[string]any{
			"template": map[string]any{
				"spec": map[string]any{
					"containers": []map[string]any{
						{"name": targetContainer, "image": img},
					},
				},
			},
		},
	}
	var updated map[string]any
	if err := s.client.PatchJSON(ctx, apiPath, "application/strategic-merge-patch+json", patch, nil, &updated); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":    true,
		"kind":       canonical,
		"namespace":  namespace,
		"name":       name,
		"container":  targetContainer,
		"image":      img,
		"generation": getInt64(updated, "metadata", "generation"),
	}, nil
}

func (s *Service) BatchUpdateWorkloadImages(ctx context.Context, items []k8s.BatchWorkloadImageItem) (*k8s.BatchOperationResult, *k8s.APIError) {
	if len(items) == 0 || len(items) > k8s.MaxLimit {
		return nil, k8s.NewError(k8s.ErrInvalidParams, fmt.Sprintf("批量修改镜像数量必须在 1 到 %d 之间", k8s.MaxLimit))
	}
	results := make([]k8s.BatchItemResult, len(items))
	sem := make(chan struct{}, 5)
	secrets := s.client.AllSecrets()
	var wg sync.WaitGroup
	for i, item := range items {
		wg.Add(1)
		go func(idx int, it k8s.BatchWorkloadImageItem) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			detail, err := s.UpdateWorkloadImage(ctx, it.Kind, it.Namespace, it.Name, it.Container, it.Image)
			if err != nil {
				results[idx] = k8s.BatchItemResult{
					Kind:      it.Kind,
					Namespace: it.Namespace,
					Name:      it.Name,
					Success:   false,
					Message:   k8s.Redact(err.Error(), secrets...),
				}
				return
			}
			results[idx] = k8s.BatchItemResult{
				Kind:      it.Kind,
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

func (s *Service) RollbackDeployment(ctx context.Context, namespace, name string, revision int64) (map[string]any, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("/apis/apps/v1/namespaces/%s/deployments/%s", encNS, encName)
	var deploy map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &deploy); err != nil {
		return nil, err
	}
	selector := getStringMap(deploy, "spec", "selector", "matchLabels")
	revs := s.listDeploymentRevisions(ctx, namespace, name, selector)
	if len(revs) < 2 && revision <= 0 {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "没有可回滚的历史版本")
	}
	targetRev := revision
	if targetRev <= 0 {
		targetRev = revs[1].Revision
	}
	var targetRSName string
	for _, r := range revs {
		if r.Revision == targetRev {
			targetRSName = r.Name
			break
		}
	}
	if targetRSName == "" {
		return nil, k8s.NewError(k8s.ErrNotFound, fmt.Sprintf("未找到 Deployment 版本 %d", targetRev))
	}
	encRS, err := k8s.EncodeSegment(targetRSName)
	if err != nil {
		return nil, err
	}
	var rs map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/apis/apps/v1/namespaces/%s/replicasets/%s", encNS, encRS), nil, nil, &rs); err != nil {
		return nil, err
	}
	tmpl := getMap(rs, "spec", "template")
	if tmpl == nil {
		return nil, k8s.NewError(k8s.ErrUpstream, "历史 ReplicaSet 缺少 pod template")
	}
	if meta := getMap(tmpl, "metadata"); meta != nil {
		if labels := getMap(meta, "labels"); labels != nil {
			delete(labels, "pod-template-hash")
		}
	}
	patch := map[string]any{"spec": map[string]any{"template": tmpl}}
	if err := s.client.PatchJSON(ctx, apiPath, "application/strategic-merge-patch+json", patch, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":          true,
		"namespace":        namespace,
		"name":             name,
		"rolledBackToRev":  targetRev,
		"sourceReplicaSet": targetRSName,
	}, nil
}

func (s *Service) TriggerCronJob(ctx context.Context, namespace, name string) (map[string]any, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var cj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/apis/batch/v1/namespaces/%s/cronjobs/%s", encNS, encName), nil, nil, &cj); err != nil {
		return nil, err
	}
	jobSpec := getMap(cj, "spec", "jobTemplate", "spec")
	if jobSpec == nil {
		return nil, k8s.NewError(k8s.ErrUpstream, "CronJob 缺少 spec.jobTemplate.spec")
	}
	jobName := fmt.Sprintf("%s-manual-%d", name, time.Now().Unix())
	if len(jobName) > 63 {
		jobName = jobName[len(jobName)-63:]
	}
	job := map[string]any{
		"apiVersion": "batch/v1",
		"kind":       "Job",
		"metadata": map[string]any{
			"name":      jobName,
			"namespace": namespace,
			"annotations": map[string]any{
				"cronjob.kubernetes.io/instantiate": "manual",
			},
			"ownerReferences": []map[string]any{
				{
					"apiVersion": "batch/v1",
					"kind":       "CronJob",
					"name":       name,
					"uid":        getString(cj, "metadata", "uid"),
				},
			},
		},
		"spec": jobSpec,
	}
	var created map[string]any
	if err := s.client.DoJSON(ctx, http.MethodPost, fmt.Sprintf("/apis/batch/v1/namespaces/%s/jobs", encNS), nil, job, &created); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":   true,
		"namespace": namespace,
		"cronJob":   name,
		"jobName":   getString(created, "metadata", "name"),
	}, nil
}

func (s *Service) DeleteWorkload(ctx context.Context, kind, namespace, name string) (map[string]any, *k8s.APIError) {
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	apiPath := fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName)
	if err := s.client.DoJSON(ctx, http.MethodDelete, apiPath, nil, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":   true,
		"kind":      canonical,
		"namespace": namespace,
		"name":      name,
		"deleted":   true,
	}, nil
}

func (s *Service) SuspendCronJob(ctx context.Context, namespace, name string, suspend bool) (map[string]any, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	patch := map[string]any{"spec": map[string]any{"suspend": suspend}}
	if err := s.client.PatchJSON(ctx, fmt.Sprintf("/apis/batch/v1/namespaces/%s/cronjobs/%s", encNS, encName), "application/merge-patch+json", patch, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":   true,
		"namespace": namespace,
		"name":      name,
		"suspend":   suspend,
	}, nil
}

// GetWorkloadLogs aggregates trailing logs from up to 5 replica pods in parallel, redacted and capped at 256KB.
func (s *Service) GetWorkloadLogs(ctx context.Context, kind, namespace, name string, tailLines int) (*k8s.WorkloadLogsResult, *k8s.APIError) {
	base, plural, canonical, err := workloadAPIBase(kind)
	if err != nil {
		return nil, err
	}
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName), nil, nil, &obj); err != nil {
		return nil, err
	}
	selector := getStringMap(obj, "spec", "selector", "matchLabels")
	if len(selector) == 0 {
		return &k8s.WorkloadLogsResult{Kind: canonical, Namespace: namespace, Name: name, Pods: []string{}}, nil
	}
	parts := make([]string, 0, len(selector))
	for k, v := range selector {
		parts = append(parts, k+"="+v)
	}
	sort.Strings(parts)
	pods, pErr := s.ListPods(ctx, namespace, "", "", strings.Join(parts, ","), 20)
	if pErr != nil {
		return nil, pErr
	}
	if len(pods) > 5 {
		pods = pods[:5]
	}
	if tailLines <= 0 {
		tailLines = 80
	}
	if tailLines > 300 {
		tailLines = 300
	}

	type podLogPart struct {
		pod string
		txt string
	}
	results := make([]podLogPart, len(pods))
	var wg sync.WaitGroup
	for i, p := range pods {
		wg.Add(1)
		go func(idx int, pod k8s.PodSummary) {
			defer wg.Done()
			lr, lErr := s.GetPodLogs(ctx, namespace, pod.Name, "", false, tailLines, 0, true)
			if lErr != nil || strings.TrimSpace(lr.Content) == "" {
				return
			}
			var b strings.Builder
			for _, line := range strings.Split(strings.TrimRight(lr.Content, "\n"), "\n") {
				b.WriteByte('[')
				b.WriteString(pod.Name)
				b.WriteString("] ")
				b.WriteString(line)
				b.WriteByte('\n')
			}
			results[idx] = podLogPart{pod: pod.Name, txt: b.String()}
		}(i, p)
	}
	wg.Wait()

	var combined strings.Builder
	podNames := make([]string, 0, len(pods))
	for _, r := range results {
		if r.pod != "" {
			podNames = append(podNames, r.pod)
			combined.WriteString(r.txt)
		}
	}
	const maxAggBytes = 256 * 1024
	raw := combined.String()
	truncated := len(raw) > maxAggBytes
	clean := k8s.RedactAndTruncate(raw, maxAggBytes, s.client.AllSecrets()...)
	return &k8s.WorkloadLogsResult{
		Kind:      canonical,
		Namespace: namespace,
		Name:      name,
		Pods:      podNames,
		Content:   clean,
		Truncated: truncated,
	}, nil
}
