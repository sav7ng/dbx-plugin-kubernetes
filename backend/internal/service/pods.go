package service

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func (s *Service) ListPods(ctx context.Context, namespace, keyword, nodeName, labelSelector string, limit int) ([]k8s.PodSummary, *k8s.APIError) {
	page, err := s.ListPodsPage(ctx, namespace, keyword, nodeName, labelSelector, "", limit)
	if err != nil {
		return nil, err
	}
	return page.Items, nil
}

func (s *Service) ListPodsPage(ctx context.Context, namespace, keyword, nodeName, labelSelector, continueToken string, limit int) (*k8s.PodListPage, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "pods")
	if err != nil {
		return nil, err
	}
	q := url.Values{}
	if strings.TrimSpace(nodeName) != "" {
		q.Set("fieldSelector", "spec.nodeName="+strings.TrimSpace(nodeName))
	}
	if strings.TrimSpace(labelSelector) != "" {
		q.Set("labelSelector", strings.TrimSpace(labelSelector))
	}
	if strings.TrimSpace(continueToken) != "" {
		q.Set("continue", strings.TrimSpace(continueToken))
	}
	var list struct {
		Metadata struct {
			Continue           string `json:"continue"`
			RemainingItemCount int64  `json:"remainingItemCount"`
		} `json:"metadata"`
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, q, limit, &list); err != nil {
		return nil, err
	}

	// Best-effort Pod Metrics merge (degrades gracefully if metrics-server absent).
	type containerMetric struct {
		cpuMilli int64
		memBytes int64
	}
	type podMetric struct {
		cpuMilli   int64
		memBytes   int64
		containers map[string]containerMetric
	}
	metricsMap := map[string]podMetric{}
	metricsOK := false
	if mPath, mErr := namespacedPath("/apis/metrics.k8s.io/v1beta1", namespace, "pods"); mErr == nil {
		var mList struct {
			Items []map[string]any `json:"items"`
		}
		if err := s.client.ListJSON(ctx, mPath, nil, k8s.MaxLimit, &mList); err == nil {
			metricsOK = true
			for _, item := range mList.Items {
				key := getString(item, "metadata", "namespace") + "/" + getString(item, "metadata", "name")
				var cpuTotal, memTotal int64
				cMap := map[string]containerMetric{}
				for _, rawC := range getSlice(item, "containers") {
					cm := asMap(rawC)
					cCPU := parseCPUMilli(getString(cm, "usage", "cpu"))
					cMem := parseMemBytes(getString(cm, "usage", "memory"))
					cpuTotal += cCPU
					memTotal += cMem
					if cName := getString(cm, "name"); cName != "" {
						cMap[cName] = containerMetric{cpuMilli: cCPU, memBytes: cMem}
					}
				}
				metricsMap[key] = podMetric{cpuMilli: cpuTotal, memBytes: memTotal, containers: cMap}
			}
		}
	}

	kw := strings.ToLower(strings.TrimSpace(keyword))
	out := make([]k8s.PodSummary, 0, len(list.Items))
	for _, item := range list.Items {
		ps := summarizePod(item)
		if metricsOK {
			ps.MetricsAvailable = true
			if m, ok := metricsMap[ps.Namespace+"/"+ps.Name]; ok {
				ps.CPUUsageMilli = m.cpuMilli
				ps.MemUsageBytes = m.memBytes
				for i := range ps.Containers {
					if cm, exists := m.containers[ps.Containers[i].Name]; exists {
						ps.Containers[i].CPUUsageMilli = cm.cpuMilli
						ps.Containers[i].MemUsageBytes = cm.memBytes
					}
				}
			}
		}
		if kw != "" && !strings.Contains(strings.ToLower(ps.Name), kw) &&
			!strings.Contains(strings.ToLower(ps.Namespace), kw) &&
			!strings.Contains(strings.ToLower(ps.NodeName), kw) &&
			!strings.Contains(strings.ToLower(ps.Status), kw) {
			continue
		}
		out = append(out, ps)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Namespace != out[j].Namespace {
			return out[i].Namespace < out[j].Namespace
		}
		return out[i].Name < out[j].Name
	})
	return &k8s.PodListPage{
		Items:              out,
		ContinueToken:      list.Metadata.Continue,
		RemainingItemCount: list.Metadata.RemainingItemCount,
		MetricsAvailable:   metricsOK,
	}, nil
}

func summarizePod(item map[string]any) k8s.PodSummary {
	phase := getString(item, "status", "phase")
	displayStatus := phase
	if getString(item, "metadata", "deletionTimestamp") != "" {
		displayStatus = "Terminating"
	}

	statusByName := map[string]map[string]any{}
	for _, rawCS := range getSlice(item, "status", "containerStatuses") {
		cs := asMap(rawCS)
		statusByName[getString(cs, "name")] = cs
	}
	initStatusByName := map[string]map[string]any{}
	for _, rawCS := range getSlice(item, "status", "initContainerStatuses") {
		cs := asMap(rawCS)
		initStatusByName[getString(cs, "name")] = cs
	}

	readyCount := 0
	restartTotal := 0
	containers := make([]k8s.ContainerSummary, 0)

	appendContainer := func(rawC any, isInit bool, stMap map[string]map[string]any) {
		c := asMap(rawC)
		cName := getString(c, "name")
		cs := stMap[cName]
		ready := getBool(cs, "ready")
		restarts := getInt(cs, "restartCount")
		if !isInit {
			if ready {
				readyCount++
			}
			restartTotal += restarts
		}
		stateStr := "unknown"
		reason := ""
		msg := ""
		startedAt := ""
		if st := getMap(cs, "state"); st != nil {
			if w := getMap(st, "waiting"); w != nil {
				stateStr = "waiting"
				reason = getString(w, "reason")
				msg = getString(w, "message")
				if reason != "" && displayStatus != "Terminating" {
					displayStatus = reason
				}
			} else if r := getMap(st, "running"); r != nil {
				stateStr = "running"
				startedAt = getString(r, "startedAt")
			} else if tm := getMap(st, "terminated"); tm != nil {
				stateStr = "terminated"
				reason = getString(tm, "reason")
				msg = getString(tm, "message")
				if reason != "" && !isInit && phase != "Succeeded" && displayStatus != "Terminating" {
					displayStatus = reason
				}
			}
		}
		ports := make([]string, 0)
		for _, rawP := range getSlice(c, "ports") {
			pm := asMap(rawP)
			pNum := getInt(pm, "containerPort")
			proto := getString(pm, "protocol")
			if proto == "" {
				proto = "TCP"
			}
			if pNum > 0 {
				ports = append(ports, fmt.Sprintf("%d/%s", pNum, proto))
			}
		}
		containers = append(containers, k8s.ContainerSummary{
			Name:            cName,
			Image:           getString(c, "image"),
			ImagePullPolicy: getString(c, "imagePullPolicy"),
			Ready:           ready,
			RestartCount:    restarts,
			State:           stateStr,
			Reason:          reason,
			Message:         msg,
			StartedAt:       startedAt,
			Ports:           ports,
			Init:            isInit,
		})
	}

	for _, raw := range getSlice(item, "spec", "initContainers") {
		appendContainer(raw, true, initStatusByName)
	}
	specContainers := getSlice(item, "spec", "containers")
	for _, raw := range specContainers {
		appendContainer(raw, false, statusByName)
	}

	ownerKind, ownerName := "", ""
	for _, rawRef := range getSlice(item, "metadata", "ownerReferences") {
		ref := asMap(rawRef)
		if ownerKind == "" {
			ownerKind = getString(ref, "kind")
			ownerName = getString(ref, "name")
		}
		if getBool(ref, "controller") {
			ownerKind = getString(ref, "kind")
			ownerName = getString(ref, "name")
			break
		}
	}

	conditions := make([]k8s.PodConditionSummary, 0)
	for _, rawCond := range getSlice(item, "status", "conditions") {
		cm := asMap(rawCond)
		conditions = append(conditions, k8s.PodConditionSummary{
			Type:               getString(cm, "type"),
			Status:             getString(cm, "status"),
			Reason:             getString(cm, "reason"),
			Message:            getString(cm, "message"),
			LastTransitionTime: getString(cm, "lastTransitionTime"),
		})
	}

	return k8s.PodSummary{
		Name:              getString(item, "metadata", "name"),
		Namespace:         getString(item, "metadata", "namespace"),
		Phase:             phase,
		Status:            displayStatus,
		ReadyContainers:   readyCount,
		TotalContainers:   len(specContainers),
		RestartCount:      restartTotal,
		NodeName:          getString(item, "spec", "nodeName"),
		PodIP:             getString(item, "status", "podIP"),
		HostIP:            getString(item, "status", "hostIP"),
		QOSClass:          getString(item, "status", "qosClass"),
		OwnerKind:         ownerKind,
		OwnerName:         ownerName,
		Conditions:        conditions,
		Containers:        containers,
		CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
	}
}

func (s *Service) GetPod(ctx context.Context, namespace, name string) (map[string]any, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var obj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/api/v1/namespaces/%s/pods/%s", encNS, encName), nil, nil, &obj); err != nil {
		return nil, err
	}
	k8s.StripManagedFields(obj)
	maskSensitiveEnvVars(obj)
	summary := summarizePod(obj)

	// Best-effort single-pod metrics enrichment.
	var podMetricObj map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("/apis/metrics.k8s.io/v1beta1/namespaces/%s/pods/%s", encNS, encName), nil, nil, &podMetricObj); err == nil {
		summary.MetricsAvailable = true
		var totalCPU, totalMem int64
		for _, rawC := range getSlice(podMetricObj, "containers") {
			cm := asMap(rawC)
			cName := getString(cm, "name")
			cCPU := parseCPUMilli(getString(cm, "usage", "cpu"))
			cMem := parseMemBytes(getString(cm, "usage", "memory"))
			totalCPU += cCPU
			totalMem += cMem
			for i := range summary.Containers {
				if summary.Containers[i].Name == cName {
					summary.Containers[i].CPUUsageMilli = cCPU
					summary.Containers[i].MemUsageBytes = cMem
				}
			}
		}
		summary.CPUUsageMilli = totalCPU
		summary.MemUsageBytes = totalMem
	}

	allEvents, _ := s.ListEvents(ctx, namespace, "", 100)
	events := make([]k8s.EventItem, 0)
	for _, ev := range allEvents {
		if ev.ObjectName == name && ev.ObjectKind == "Pod" {
			events = append(events, ev)
		}
	}
	return map[string]any{
		"summary":          summary,
		"containerDetails": extractContainerDetails(obj),
		"object":           obj,
		"events":           events,
	}, nil
}

func extractContainerDetails(pod map[string]any) []k8s.ContainerSpecDetail {
	spec := getMap(pod, "spec")
	if spec == nil {
		return nil
	}
	out := make([]k8s.ContainerSpecDetail, 0)
	addGroup := func(group string, isInit bool) {
		for _, rawC := range asSlice(spec[group]) {
			c := asMap(rawC)
			det := k8s.ContainerSpecDetail{
				Name:       getString(c, "name"),
				Image:      getString(c, "image"),
				Init:       isInit,
				CPURequest: getString(c, "resources", "requests", "cpu"),
				CPULimit:   getString(c, "resources", "limits", "cpu"),
				MemRequest: getString(c, "resources", "requests", "memory"),
				MemLimit:   getString(c, "resources", "limits", "memory"),
			}
			for _, rawE := range asSlice(c["env"]) {
				e := asMap(rawE)
				ev := k8s.EnvVarSummary{Name: getString(e, "name")}
				if val, ok := e["value"].(string); ok {
					ev.Value = val
				} else if vf := getMap(e, "valueFrom"); vf != nil {
					switch {
					case vf["secretKeyRef"] != nil:
						ev.Source = "secret:" + getString(vf, "secretKeyRef", "name") + "/" + getString(vf, "secretKeyRef", "key")
					case vf["configMapKeyRef"] != nil:
						ev.Source = "configMap:" + getString(vf, "configMapKeyRef", "name") + "/" + getString(vf, "configMapKeyRef", "key")
					case vf["fieldRef"] != nil:
						ev.Source = "fieldRef:" + getString(vf, "fieldRef", "fieldPath")
					case vf["resourceFieldRef"] != nil:
						ev.Source = "resourceFieldRef:" + getString(vf, "resourceFieldRef", "resource")
					default:
						ev.Source = "valueFrom"
					}
				}
				det.Env = append(det.Env, ev)
			}
			for _, pKey := range []string{"livenessProbe", "readinessProbe", "startupProbe"} {
				if pm := getMap(c, pKey); pm != nil {
					label := strings.TrimSuffix(pKey, "Probe")
					if h := getMap(pm, "httpGet"); h != nil {
						det.Probes = append(det.Probes, fmt.Sprintf("%s: httpGet %s:%v", label, getString(h, "path"), h["port"]))
					} else if t := getMap(pm, "tcpSocket"); t != nil {
						det.Probes = append(det.Probes, fmt.Sprintf("%s: tcpSocket %v", label, t["port"]))
					} else if pm["exec"] != nil {
						det.Probes = append(det.Probes, fmt.Sprintf("%s: exec", label))
					} else {
						det.Probes = append(det.Probes, label)
					}
				}
			}
			for _, rawVM := range asSlice(c["volumeMounts"]) {
				vm := asMap(rawVM)
				ro := ""
				if getBool(vm, "readOnly") {
					ro = " (ro)"
				}
				det.VolumeMounts = append(det.VolumeMounts, fmt.Sprintf("%s -> %s%s", getString(vm, "name"), getString(vm, "mountPath"), ro))
			}
			out = append(out, det)
		}
	}
	addGroup("initContainers", true)
	addGroup("containers", false)
	return out
}

func maskSensitiveEnvVars(pod map[string]any) {
	spec := getMap(pod, "spec")
	if spec == nil {
		return
	}
	for _, group := range []string{"containers", "initContainers"} {
		for _, rawC := range asSlice(spec[group]) {
			c := asMap(rawC)
			for _, rawE := range asSlice(c["env"]) {
				e := asMap(rawE)
				name := strings.ToUpper(getString(e, "name"))
				if _, hasVal := e["value"]; hasVal && (strings.Contains(name, "PASSWORD") || strings.Contains(name, "SECRET") || strings.Contains(name, "TOKEN") || strings.Contains(name, "KEY")) {
					e["value"] = "<REDACTED>"
				}
			}
		}
	}
}

func (s *Service) GetPodLogs(ctx context.Context, namespace, name, container string, previous bool, tailLines, sinceSeconds int, timestamps bool) (*k8s.PodLogResult, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	if tailLines <= 0 {
		tailLines = 200
	}
	if tailLines > 2000 {
		tailLines = 2000
	}
	q := url.Values{}
	q.Set("tailLines", strconv.Itoa(tailLines))
	q.Set("limitBytes", strconv.Itoa(k8s.MaxPodLogBytes))
	if strings.TrimSpace(container) != "" {
		if _, err := k8s.EncodeSegment(strings.TrimSpace(container)); err != nil {
			return nil, err
		}
		q.Set("container", strings.TrimSpace(container))
	}
	if previous {
		q.Set("previous", "true")
	}
	if sinceSeconds > 0 {
		q.Set("sinceSeconds", strconv.Itoa(sinceSeconds))
	}
	if timestamps {
		q.Set("timestamps", "true")
	}
	apiPath := fmt.Sprintf("/api/v1/namespaces/%s/pods/%s/log", encNS, encName)
	data, apiErr := s.client.DoRaw(ctx, http.MethodGet, apiPath, q, "", nil, int64(k8s.MaxPodLogBytes)+1024)
	if apiErr != nil {
		return nil, apiErr
	}
	raw := string(data)
	truncated := len(raw) >= k8s.MaxPodLogBytes
	clean := k8s.RedactAndTruncate(raw, k8s.MaxPodLogBytes, s.client.AllSecrets()...)
	lines := 0
	if clean != "" {
		lines = strings.Count(clean, "\n") + 1
	}
	return &k8s.PodLogResult{
		Namespace: namespace,
		Pod:       name,
		Container: strings.TrimSpace(container),
		Previous:  previous,
		Content:   clean,
		Truncated: truncated,
		LineCount: lines,
		FetchedAt: time.Now().UTC().Format(time.RFC3339),
	}, nil
}

func (s *Service) DeletePod(ctx context.Context, namespace, name string) (map[string]any, *k8s.APIError) {
	encNS, err := k8s.EncodeSegment(namespace)
	if err != nil {
		return nil, err
	}
	encName, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	if err := s.client.DoJSON(ctx, http.MethodDelete, fmt.Sprintf("/api/v1/namespaces/%s/pods/%s", encNS, encName), nil, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{
		"success":   true,
		"namespace": namespace,
		"name":      name,
		"deleted":   true,
	}, nil
}
