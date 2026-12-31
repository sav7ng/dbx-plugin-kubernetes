package service

import (
	"context"
	"net/http"
	"sort"
	"strings"
	"sync"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

func (s *Service) Overview(ctx context.Context, namespace string) (*k8s.ClusterOverview, *k8s.APIError) {
	ov := &k8s.ClusterOverview{
		Namespace: strings.TrimSpace(namespace),
		Nodes:     []k8s.NodeSummary{},
		RecentEvents: []k8s.EventItem{},
	}
	var mu sync.Mutex
	addPartial := func(label string, err *k8s.APIError) {
		if err == nil {
			return
		}
		mu.Lock()
		ov.PartialErrors = append(ov.PartialErrors, label+": "+err.Message)
		mu.Unlock()
	}

	var wg sync.WaitGroup
	var pods []k8s.PodSummary
	var nodes []k8s.NodeSummary
	var metricsOK bool

	// 1. Version
	wg.Add(1)
	go func() {
		defer wg.Done()
		var ver k8s.VersionInfo
		if err := s.client.DoJSON(ctx, http.MethodGet, "/version", nil, nil, &ver); err != nil {
			addPartial("version", err)
			return
		}
		mu.Lock()
		ov.Version = ver
		mu.Unlock()
	}()

	// 2. Nodes (with optional metrics)
	wg.Add(1)
	go func() {
		defer wg.Done()
		list, mOK, err := s.listNodesInternal(ctx)
		if err != nil {
			addPartial("nodes", err)
			return
		}
		mu.Lock()
		nodes = list
		metricsOK = mOK
		mu.Unlock()
	}()

	// 3. Namespaces
	wg.Add(1)
	go func() {
		defer wg.Done()
		ns, err := s.ListNamespaces(ctx)
		if err != nil {
			addPartial("namespaces", err)
			return
		}
		mu.Lock()
		ov.NamespaceCount = len(ns)
		mu.Unlock()
	}()

	// 4. Pods
	wg.Add(1)
	go func() {
		defer wg.Done()
		list, err := s.ListPods(ctx, namespace, "", "", "", 500)
		if err != nil {
			addPartial("pods", err)
			return
		}
		mu.Lock()
		pods = list
		mu.Unlock()
	}()

	// 5. Workloads (deployments, statefulsets, daemonsets)
	wg.Add(1)
	go func() {
		defer wg.Done()
		deps, err := s.ListWorkloads(ctx, "Deployment", namespace, "")
		if err != nil {
			addPartial("deployments", err)
		} else {
			readyCount := 0
			for _, d := range deps {
				if d.Status == "Healthy" {
					readyCount++
				}
			}
			mu.Lock()
			ov.WorkloadCounts.Deployments = len(deps)
			ov.WorkloadCounts.DeploymentsReady = readyCount
			mu.Unlock()
		}
		sts, err := s.ListWorkloads(ctx, "StatefulSet", namespace, "")
		if err != nil {
			addPartial("statefulsets", err)
		} else {
			mu.Lock()
			ov.WorkloadCounts.StatefulSets = len(sts)
			mu.Unlock()
		}
		ds, err := s.ListWorkloads(ctx, "DaemonSet", namespace, "")
		if err != nil {
			addPartial("daemonsets", err)
		} else {
			mu.Lock()
			ov.WorkloadCounts.DaemonSets = len(ds)
			mu.Unlock()
		}
	}()

	// 6. Events (Warning first)
	wg.Add(1)
	go func() {
		defer wg.Done()
		ev, err := s.ListEvents(ctx, namespace, "", 100)
		if err != nil {
			addPartial("events", err)
			return
		}
		warnings := make([]k8s.EventItem, 0)
		for _, item := range ev {
			if strings.EqualFold(item.Type, "Warning") {
				warnings = append(warnings, item)
			}
		}
		sort.SliceStable(warnings, func(i, j int) bool {
			return warnings[i].LastTimestamp > warnings[j].LastTimestamp
		})
		if len(warnings) > 12 {
			warnings = warnings[:12]
		}
		mu.Lock()
		ov.WarningCount = 0
		for _, item := range ev {
			if strings.EqualFold(item.Type, "Warning") {
				ov.WarningCount++
			}
		}
		ov.RecentEvents = warnings
		mu.Unlock()
	}()

	wg.Wait()

	// Cross-fill pod counts per node.
	podCountByNode := map[string]int{}
	for _, p := range pods {
		if p.NodeName != "" {
			podCountByNode[p.NodeName]++
		}
		ov.PodCounts.Total++
		switch p.Phase {
		case "Running":
			ov.PodCounts.Running++
			if p.Status != "Running" && p.Status != "Succeeded" {
				ov.PodCounts.Abnormal++
			}
		case "Pending":
			ov.PodCounts.Pending++
			ov.PodCounts.Abnormal++
		case "Succeeded":
			ov.PodCounts.Succeeded++
		case "Failed":
			ov.PodCounts.Failed++
			ov.PodCounts.Abnormal++
		default:
			ov.PodCounts.Abnormal++
		}
	}

	for i := range nodes {
		nodes[i].PodCount = podCountByNode[nodes[i].Name]
		ov.NodeCounts.Total++
		if nodes[i].Status == "Ready" {
			ov.NodeCounts.Ready++
		} else {
			ov.NodeCounts.NotReady++
		}
		if nodes[i].Unschedulable {
			ov.NodeCounts.Unschedulable++
		}
	}
	ov.Nodes = nodes
	ov.MetricsAvailable = metricsOK

	if ov.Version.GitVersion != "" {
		s.mu.Lock()
		s.status.GitVersion = ov.Version.GitVersion
		s.status.Platform = ov.Version.Platform
		s.status.MetricsAvailable = metricsOK
		s.mu.Unlock()
	}
	return ov, nil
}
