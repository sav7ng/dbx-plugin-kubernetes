package service

import (
	"context"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func (s *Service) listNodesInternal(ctx context.Context) ([]k8s.NodeSummary, bool, *k8s.APIError) {
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, "/api/v1/nodes", nil, k8s.MaxLimit, &list); err != nil {
		return nil, false, err
	}

	type nodeMetric struct {
		cpuMilli int64
		memBytes int64
	}
	metricsMap := map[string]nodeMetric{}
	metricsOK := false
	var mList struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, "/apis/metrics.k8s.io/v1beta1/nodes", nil, k8s.MaxLimit, &mList); err == nil {
		metricsOK = true
		for _, item := range mList.Items {
			name := getString(item, "metadata", "name")
			metricsMap[name] = nodeMetric{
				cpuMilli: parseCPUMilli(getString(item, "usage", "cpu")),
				memBytes: parseMemBytes(getString(item, "usage", "memory")),
			}
		}
	}

	out := make([]k8s.NodeSummary, 0, len(list.Items))
	for _, item := range list.Items {
		name := getString(item, "metadata", "name")
		labels := getStringMap(item, "metadata", "labels")
		roles := extractNodeRoles(labels)
		status := "Unknown"
		for _, rawCond := range getSlice(item, "status", "conditions") {
			c := asMap(rawCond)
			if getString(c, "type") == "Ready" {
				if getString(c, "status") == "True" {
					status = "Ready"
				} else {
					status = "NotReady"
				}
				break
			}
		}
		internalIP := ""
		for _, rawAddr := range getSlice(item, "status", "addresses") {
			a := asMap(rawAddr)
			if getString(a, "type") == "InternalIP" {
				internalIP = getString(a, "address")
				break
			}
		}
		taints := make([]string, 0)
		for _, rawTaint := range getSlice(item, "spec", "taints") {
			t := asMap(rawTaint)
			k := getString(t, "key")
			v := getString(t, "value")
			eff := getString(t, "effect")
			if v != "" {
				taints = append(taints, k+"="+v+":"+eff)
			} else {
				taints = append(taints, k+":"+eff)
			}
		}
		cpuCap := getString(item, "status", "capacity", "cpu")
		cpuAlloc := getString(item, "status", "allocatable", "cpu")
		memCap := getString(item, "status", "capacity", "memory")
		memAlloc := getString(item, "status", "allocatable", "memory")
		podsAlloc, _ := strconv.Atoi(getString(item, "status", "allocatable", "pods"))

		ns := k8s.NodeSummary{
			Name:              name,
			Status:            status,
			Roles:             roles,
			Unschedulable:     getBool(item, "spec", "unschedulable"),
			KubeletVersion:    getString(item, "status", "nodeInfo", "kubeletVersion"),
			OSImage:           getString(item, "status", "nodeInfo", "osImage"),
			ContainerRuntime:  getString(item, "status", "nodeInfo", "containerRuntimeVersion"),
			InternalIP:        internalIP,
			CPUCapacity:       cpuCap,
			CPUAllocatable:    cpuAlloc,
			CPUAllocMilli:     parseCPUMilli(cpuAlloc),
			MemCapacity:       memCap,
			MemAllocatable:    memAlloc,
			MemAllocBytes:     parseMemBytes(memAlloc),
			PodAllocatable:    podsAlloc,
			MetricsAvailable:  metricsOK,
			Labels:            labels,
			Taints:            taints,
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		}
		if m, ok := metricsMap[name]; ok {
			ns.CPUUsageMilli = m.cpuMilli
			ns.MemUsageBytes = m.memBytes
		}
		out = append(out, ns)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, metricsOK, nil
}

func extractNodeRoles(labels map[string]string) []string {
	roles := make([]string, 0)
	for k := range labels {
		if strings.HasPrefix(k, "node-role.kubernetes.io/") {
			r := strings.TrimPrefix(k, "node-role.kubernetes.io/")
			if r != "" {
				roles = append(roles, r)
			}
		}
	}
	if len(roles) == 0 {
		roles = append(roles, "worker")
	}
	sort.Strings(roles)
	return roles
}

func (s *Service) ListNodes(ctx context.Context) ([]k8s.NodeSummary, *k8s.APIError) {
	nodes, _, err := s.listNodesInternal(ctx)
	if err != nil {
		return nil, err
	}
	if pods, pErr := s.ListPods(ctx, "", "", "", "", 500); pErr == nil {
		counts := map[string]int{}
		for _, p := range pods {
			if p.NodeName != "" {
				counts[p.NodeName]++
			}
		}
		for i := range nodes {
			nodes[i].PodCount = counts[nodes[i].Name]
		}
	}
	return nodes, nil
}

func (s *Service) GetNode(ctx context.Context, name string) (map[string]any, *k8s.APIError) {
	enc, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	var node map[string]any
	if err := s.client.DoJSON(ctx, http.MethodGet, "/api/v1/nodes/"+enc, nil, nil, &node); err != nil {
		return nil, err
	}
	pods, _ := s.ListPods(ctx, "", "", name, "", 200)
	k8s.StripManagedFields(node)
	return map[string]any{
		"node": node,
		"pods": pods,
	}, nil
}

func (s *Service) CordonNode(ctx context.Context, name string, unschedulable bool) (map[string]any, *k8s.APIError) {
	enc, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	patch := map[string]any{
		"spec": map[string]any{
			"unschedulable": unschedulable,
		},
	}
	if err := s.client.PatchJSON(ctx, "/api/v1/nodes/"+enc, "application/merge-patch+json", patch, nil, nil); err != nil {
		return nil, err
	}
	action := "uncordoned"
	if unschedulable {
		action = "cordoned"
	}
	return map[string]any{
		"success":       true,
		"node":          name,
		"unschedulable": unschedulable,
		"status":        action,
	}, nil
}

// DrainNode cordons the node and evicts eligible pods via policy/v1 Eviction (respects PDBs).
// Skips mirror pods, DaemonSet-managed pods, and terminated pods.
func (s *Service) DrainNode(ctx context.Context, name string) (*k8s.NodeDrainResult, *k8s.APIError) {
	if _, err := s.CordonNode(ctx, name, true); err != nil {
		return nil, err
	}
	res := &k8s.NodeDrainResult{
		Node:    name,
		Evicted: []string{},
		Skipped: []string{},
	}

	var podList struct {
		Items []map[string]any `json:"items"`
	}
	q := url.Values{"fieldSelector": {"spec.nodeName=" + strings.TrimSpace(name)}}
	if err := s.client.ListJSON(ctx, "/api/v1/pods", q, 200, &podList); err != nil {
		return nil, err
	}

	for _, pod := range podList.Items {
		ns := getString(pod, "metadata", "namespace")
		pName := getString(pod, "metadata", "name")
		ref := ns + "/" + pName
		phase := getString(pod, "status", "phase")
		if phase == "Succeeded" || phase == "Failed" {
			res.Skipped = append(res.Skipped, ref+" (terminated)")
			continue
		}
		if ann := getStringMap(pod, "metadata", "annotations"); ann["kubernetes.io/config.mirror"] != "" {
			res.Skipped = append(res.Skipped, ref+" (mirror)")
			continue
		}
		isDS := false
		for _, rawOwner := range getSlice(pod, "metadata", "ownerReferences") {
			if getString(asMap(rawOwner), "kind") == "DaemonSet" {
				isDS = true
				break
			}
		}
		if isDS {
			res.Skipped = append(res.Skipped, ref+" (DaemonSet)")
			continue
		}
		encNS, e1 := k8s.EncodeSegment(ns)
		encPod, e2 := k8s.EncodeSegment(pName)
		if e1 != nil || e2 != nil {
			res.Errors = append(res.Errors, ref+": invalid name")
			continue
		}
		eviction := map[string]any{
			"apiVersion": "policy/v1",
			"kind":       "Eviction",
			"metadata": map[string]any{
				"name":      pName,
				"namespace": ns,
			},
		}
		if err := s.client.DoJSON(ctx, http.MethodPost, "/api/v1/namespaces/"+encNS+"/pods/"+encPod+"/eviction", nil, eviction, nil); err != nil {
			res.Errors = append(res.Errors, ref+": "+err.Message)
			continue
		}
		res.Evicted = append(res.Evicted, ref)
	}
	return res, nil
}

func (s *Service) UpdateNodeLabels(ctx context.Context, name string, labels map[string]any) (map[string]any, *k8s.APIError) {
	enc, err := k8s.EncodeSegment(name)
	if err != nil {
		return nil, err
	}
	patch := map[string]any{
		"metadata": map[string]any{
			"labels": labels,
		},
	}
	if err := s.client.PatchJSON(ctx, "/api/v1/nodes/"+enc, "application/merge-patch+json", patch, nil, nil); err != nil {
		return nil, err
	}
	return map[string]any{"success": true, "node": name}, nil
}

func (s *Service) ListNamespaces(ctx context.Context) ([]k8s.NamespaceSummary, *k8s.APIError) {
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, "/api/v1/namespaces", nil, k8s.MaxLimit, &list); err != nil {
		return nil, err
	}
	out := make([]k8s.NamespaceSummary, 0, len(list.Items))
	for _, item := range list.Items {
		out = append(out, k8s.NamespaceSummary{
			Name:              getString(item, "metadata", "name"),
			Status:            getString(item, "status", "phase"),
			Labels:            getStringMap(item, "metadata", "labels"),
			CreationTimestamp: getString(item, "metadata", "creationTimestamp"),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

func (s *Service) CreateNamespace(ctx context.Context, name string, labels map[string]string) (*k8s.NamespaceSummary, *k8s.APIError) {
	if _, err := k8s.EncodeSegment(name); err != nil {
		return nil, err
	}
	meta := map[string]any{"name": name}
	if len(labels) > 0 {
		meta["labels"] = labels
	}
	body := map[string]any{
		"apiVersion": "v1",
		"kind":       "Namespace",
		"metadata":   meta,
	}
	var created map[string]any
	if err := s.client.DoJSON(ctx, http.MethodPost, "/api/v1/namespaces", nil, body, &created); err != nil {
		return nil, err
	}
	return &k8s.NamespaceSummary{
		Name:              getString(created, "metadata", "name"),
		Status:            getString(created, "status", "phase"),
		Labels:            getStringMap(created, "metadata", "labels"),
		CreationTimestamp: getString(created, "metadata", "creationTimestamp"),
	}, nil
}

func (s *Service) ListEvents(ctx context.Context, namespace, eventType string, limit int) ([]k8s.EventItem, *k8s.APIError) {
	path, err := namespacedPath("/api/v1", namespace, "events")
	if err != nil {
		return nil, err
	}
	q := url.Values{}
	if t := strings.TrimSpace(eventType); t != "" {
		q.Set("fieldSelector", "type="+t)
	}
	var list struct {
		Items []map[string]any `json:"items"`
	}
	if err := s.client.ListJSON(ctx, path, q, limit, &list); err != nil {
		return nil, err
	}
	out := make([]k8s.EventItem, 0, len(list.Items))
	for _, item := range list.Items {
		ts := getString(item, "lastTimestamp")
		if ts == "" {
			ts = getString(item, "eventTime")
		}
		if ts == "" {
			ts = getString(item, "metadata", "creationTimestamp")
		}
		count := getInt(item, "count")
		if count <= 0 {
			count = 1
		}
		out = append(out, k8s.EventItem{
			Namespace:     getString(item, "metadata", "namespace"),
			Name:          getString(item, "metadata", "name"),
			Type:          getString(item, "type"),
			Reason:        getString(item, "reason"),
			Message:       k8s.RedactAndTruncate(getString(item, "message"), 600, s.client.AllSecrets()...),
			Count:         count,
			ObjectKind:    getString(item, "involvedObject", "kind"),
			ObjectName:    getString(item, "involvedObject", "name"),
			Source:        getString(item, "source", "component"),
			FirstSeen:     getString(item, "firstTimestamp"),
			LastTimestamp: ts,
		})
	}
	sort.SliceStable(out, func(i, j int) bool {
		return out[i].LastTimestamp > out[j].LastTimestamp
	})
	return out, nil
}
