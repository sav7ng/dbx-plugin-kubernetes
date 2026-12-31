package service

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
)

type ReadinessResult struct {
	Ready         bool              `json:"ready"`
	GitVersion    string            `json:"gitVersion"`
	ReadyNodes    int               `json:"readyNodes"`
	TotalNodes    int               `json:"totalNodes"`
	Namespace     string            `json:"namespace"`
	Workloads     []ReadinessTarget `json:"workloads,omitempty"`
	Blockers      []string          `json:"blockers"`
}

type ReadinessTarget struct {
	Kind      string `json:"kind"`
	Name      string `json:"name"`
	Namespace string `json:"namespace"`
	Status    string `json:"status"`
	Ready     int    `json:"ready"`
	Desired   int    `json:"desired"`
}

func (s *Service) CheckClusterReadiness(ctx context.Context, namespace string, workloads []string, minReadyNodes int) (*ReadinessResult, *k8s.APIError) {
	if minReadyNodes <= 0 {
		minReadyNodes = 1
	}
	res := &ReadinessResult{
		Namespace: strings.TrimSpace(namespace),
		Blockers:  []string{},
		Workloads: []ReadinessTarget{},
	}

	var ver k8s.VersionInfo
	if err := s.client.DoJSON(ctx, http.MethodGet, "/version", nil, nil, &ver); err != nil {
		res.Blockers = append(res.Blockers, "API Server 不可达: "+err.Message)
		return res, nil
	}
	res.GitVersion = ver.GitVersion

	nodes, _, nErr := s.listNodesInternal(ctx)
	if nErr != nil {
		res.Blockers = append(res.Blockers, "无法读取节点状态: "+nErr.Message)
	} else {
		res.TotalNodes = len(nodes)
		for _, n := range nodes {
			if n.Status == "Ready" && !n.Unschedulable {
				res.ReadyNodes++
			}
		}
		if res.ReadyNodes < minReadyNodes {
			res.Blockers = append(res.Blockers, fmt.Sprintf("可调度 Ready 节点不足（当前 %d，要求 >= %d）", res.ReadyNodes, minReadyNodes))
		}
	}

	ns := strings.TrimSpace(namespace)
	if ns == "" {
		ns = "default"
	}
	res.Namespace = ns

	if len(workloads) > 0 {
		for _, ref := range workloads {
			kind := "Deployment"
			name := strings.TrimSpace(ref)
			if strings.Contains(name, "/") {
				parts := strings.SplitN(name, "/", 2)
				kind = parts[0]
				name = parts[1]
			}
			base, plural, canonical, rErr := workloadAPIBase(kind)
			if rErr != nil {
				res.Blockers = append(res.Blockers, fmt.Sprintf("无效工作负载引用 %s: %s", ref, rErr.Message))
				continue
			}
			encNS, e1 := k8s.EncodeSegment(ns)
			encName, e2 := k8s.EncodeSegment(name)
			if e1 != nil || e2 != nil {
				res.Blockers = append(res.Blockers, "非法工作负载名称: "+ref)
				continue
			}
			var obj map[string]any
			if err := s.client.DoJSON(ctx, http.MethodGet, fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName), nil, nil, &obj); err != nil {
				res.Blockers = append(res.Blockers, fmt.Sprintf("工作负载 %s/%s 检查失败: %s", canonical, name, err.Message))
				continue
			}
			ws := summarizeWorkload(canonical, obj)
			res.Workloads = append(res.Workloads, ReadinessTarget{
				Kind:      canonical,
				Name:      name,
				Namespace: ns,
				Status:    ws.Status,
				Ready:     ws.Ready,
				Desired:   ws.Desired,
			})
			if ws.Status != "Healthy" {
				res.Blockers = append(res.Blockers, fmt.Sprintf("%s/%s 当前状态为 %s（%d/%d）", canonical, name, ws.Status, ws.Ready, ws.Desired))
			}
		}
	}

	if pods, pErr := s.ListPods(ctx, ns, "", "", "", 200); pErr == nil {
		for _, p := range pods {
			if p.Status == "CrashLoopBackOff" || p.Status == "ImagePullBackOff" || p.Status == "ErrImagePull" {
				res.Blockers = append(res.Blockers, fmt.Sprintf("命名空间 %s 存在异常 Pod %s (%s)", ns, p.Name, p.Status))
			}
		}
	}

	res.Ready = len(res.Blockers) == 0
	return res, nil
}

type RolloutWaitInput struct {
	Kind           string `json:"kind"`
	Namespace      string `json:"namespace"`
	Name           string `json:"name"`
	Container      string `json:"container"`
	Image          string `json:"image"`
	TimeoutSeconds int    `json:"timeoutSeconds"`
	PollIntervalMs int    `json:"pollIntervalMs"`
}

type RolloutWaitResult struct {
	Success           bool            `json:"success"`
	Status            string          `json:"status"` // succeeded | timeout | failed
	Kind              string          `json:"kind"`
	Namespace         string          `json:"namespace"`
	Name              string          `json:"name"`
	Container         string          `json:"container"`
	Image             string          `json:"image"`
	DesiredReplicas   int             `json:"desiredReplicas"`
	UpdatedReplicas   int             `json:"updatedReplicas"`
	ReadyReplicas     int             `json:"readyReplicas"`
	AvailableReplicas int             `json:"availableReplicas"`
	ElapsedMs         int64           `json:"elapsedMs"`
	Message           string          `json:"message,omitempty"`
	AbnormalPods      []string        `json:"abnormalPods,omitempty"`
	RecentEvents      []k8s.EventItem `json:"recentEvents,omitempty"`
	LogTail           string          `json:"logTail,omitempty"`
}

func (s *Service) RolloutImageAndWait(ctx context.Context, in RolloutWaitInput) (*RolloutWaitResult, *k8s.APIError) {
	if in.Kind == "" {
		in.Kind = "Deployment"
	}
	upd, err := s.UpdateWorkloadImage(ctx, in.Kind, in.Namespace, in.Name, in.Container, in.Image)
	if err != nil {
		return nil, err
	}
	canonical := upd["kind"].(string)
	targetGen := upd["generation"].(int64)
	targetContainer := upd["container"].(string)

	timeout := in.TimeoutSeconds
	if timeout <= 0 {
		timeout = 180
	}
	if timeout > 600 {
		timeout = 600
	}
	interval := time.Duration(in.PollIntervalMs) * time.Millisecond
	if interval <= 0 {
		interval = 3 * time.Second
	}
	if interval < 50*time.Millisecond {
		interval = 50 * time.Millisecond
	}

	base, plural, _, _ := workloadAPIBase(canonical)
	encNS, _ := k8s.EncodeSegment(in.Namespace)
	encName, _ := k8s.EncodeSegment(in.Name)
	apiPath := fmt.Sprintf("%s/namespaces/%s/%s/%s", base, encNS, plural, encName)

	start := time.Now()
	deadline := start.Add(time.Duration(timeout) * time.Second)

	res := &RolloutWaitResult{
		Kind:      canonical,
		Namespace: in.Namespace,
		Name:      in.Name,
		Container: targetContainer,
		Image:     in.Image,
	}

	for {
		var obj map[string]any
		if gErr := s.client.DoJSON(ctx, http.MethodGet, apiPath, nil, nil, &obj); gErr != nil {
			res.Status = "failed"
			res.Message = gErr.Message
			res.ElapsedMs = time.Since(start).Milliseconds()
			return res, nil
		}
		obsGen := getInt64(obj, "status", "observedGeneration")
		ws := summarizeWorkload(canonical, obj)
		res.DesiredReplicas = ws.Desired
		res.UpdatedReplicas = ws.Updated
		res.ReadyReplicas = ws.Ready
		res.AvailableReplicas = ws.Available

		if obsGen >= targetGen && ws.Updated >= ws.Desired && ws.Ready >= ws.Desired && (canonical == "StatefulSet" || ws.Available >= ws.Desired) {
			res.Success = true
			res.Status = "succeeded"
			res.ElapsedMs = time.Since(start).Milliseconds()
			res.Message = "滚动更新完成"
			return res, nil
		}

		if time.Now().After(deadline) || ctx.Err() != nil {
			res.Status = "timeout"
			res.ElapsedMs = time.Since(start).Milliseconds()
			res.Message = fmt.Sprintf("等待滚动更新超时（%ds）：ready=%d/%d updated=%d", timeout, ws.Ready, ws.Desired, ws.Updated)
			s.attachRolloutDiagnostics(ctx, res, ws.Selector)
			return res, nil
		}

		select {
		case <-ctx.Done():
			res.Status = "timeout"
			res.ElapsedMs = time.Since(start).Milliseconds()
			res.Message = "等待滚动更新被取消或超时"
			s.attachRolloutDiagnostics(ctx, res, ws.Selector)
			return res, nil
		case <-time.After(interval):
		}
	}
}

func (s *Service) attachRolloutDiagnostics(ctx context.Context, res *RolloutWaitResult, selector map[string]string) {
	if len(selector) > 0 {
		parts := make([]string, 0, len(selector))
		for k, v := range selector {
			parts = append(parts, k+"="+v)
		}
		if pods, err := s.ListPods(ctx, res.Namespace, "", "", strings.Join(parts, ","), 50); err == nil {
			var firstBadPod string
			for _, p := range pods {
				if p.Status != "Running" || p.ReadyContainers < p.TotalContainers {
					res.AbnormalPods = append(res.AbnormalPods, fmt.Sprintf("%s (%s)", p.Name, p.Status))
					if firstBadPod == "" {
						firstBadPod = p.Name
					}
				}
			}
			if firstBadPod != "" {
				if logRes, lErr := s.GetPodLogs(ctx, res.Namespace, firstBadPod, res.Container, false, 80, 0, true); lErr == nil {
					res.LogTail = k8s.RedactAndTruncate(logRes.Content, 8192, s.client.AllSecrets()...)
				}
			}
		}
	}
	if evs, err := s.ListEvents(ctx, res.Namespace, "Warning", 20); err == nil {
		if len(evs) > 10 {
			evs = evs[:10]
		}
		res.RecentEvents = evs
	}
}
