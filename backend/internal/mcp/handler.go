package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/service"
)

type pooledSession struct {
	fingerprint string
	svc         *service.Service
}

// Pool caches authenticated Kubernetes sessions per connection ID + config fingerprint.
type Pool struct {
	mu       sync.Mutex
	sessions map[string]pooledSession
}

func NewPool() *Pool {
	return &Pool{sessions: map[string]pooledSession{}}
}

func (p *Pool) GetOrCreate(ctx context.Context, connID string, cfg k8s.EndpointConfig) (*service.Service, *k8s.APIError) {
	fp := cfg.Fingerprint()
	if connID != "" {
		p.mu.Lock()
		if existing, ok := p.sessions[connID]; ok && existing.fingerprint == fp {
			p.mu.Unlock()
			return existing.svc, nil
		}
		p.mu.Unlock()
	}

	client, err := k8s.NewClient(cfg)
	if err != nil {
		return nil, k8s.NewError(k8s.ErrUpstream, "初始化 Kubernetes 客户端失败："+k8s.Redact(err.Error(), cfg.AllSecrets()...))
	}
	svc := service.New(client)
	if _, connErr := svc.Connect(ctx); connErr != nil {
		return nil, connErr
	}
	if connID != "" {
		p.mu.Lock()
		prev, existed := p.sessions[connID]
		p.sessions[connID] = pooledSession{fingerprint: fp, svc: svc}
		p.mu.Unlock()
		if existed && prev.svc != nil && prev.svc != svc {
			prev.svc.Close()
		}
	}
	return svc, nil
}

// Evict removes and closes any cached MCP session for connID (e.g., on disconnect or config update).
func (p *Pool) Evict(connID string) {
	if connID == "" {
		return
	}
	p.mu.Lock()
	prev, ok := p.sessions[connID]
	delete(p.sessions, connID)
	p.mu.Unlock()
	if ok && prev.svc != nil {
		prev.svc.Close()
	}
}

func TextResult(text string, isError bool) map[string]any {
	return map[string]any{
		"content": []map[string]any{
			{"type": "text", "text": text},
		},
		"isError": isError,
	}
}

func JSONResult(val any) map[string]any {
	encoded, err := json.MarshalIndent(val, "", "  ")
	if err != nil {
		return TextResult("Failed to encode tool result: "+err.Error(), true)
	}
	return TextResult(string(encoded), false)
}

func Call(ctx context.Context, svc *service.Service, tool string, args map[string]any) map[string]any {
	if args == nil {
		args = map[string]any{}
	}
	secrets := svc.Client().AllSecrets()
	wrap := func(res any, err *k8s.APIError) map[string]any {
		if err != nil {
			return TextResult(k8s.Redact(err.Error(), secrets...), true)
		}
		return JSONResult(res)
	}

	switch tool {
	// cluster
	case "get_cluster_overview":
		return wrap(svc.Overview(ctx, argStr(args, "namespace")))
	case "list_nodes":
		return wrap(svc.ListNodes(ctx))
	case "get_node":
		return wrap(svc.GetNode(ctx, argStr(args, "name")))
	case "cordon_node":
		return wrap(svc.CordonNode(ctx, argStr(args, "name"), argBool(args, "unschedulable")))
	case "drain_node":
		return wrap(svc.DrainNode(ctx, argStr(args, "name")))
	case "list_namespaces":
		return wrap(svc.ListNamespaces(ctx))
	case "list_quotas":
		return wrap(svc.ListQuotas(ctx, argStr(args, "namespace")))

	// workloads
	case "list_workloads":
		return wrap(svc.ListWorkloads(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "keyword")))
	case "get_workload":
		return wrap(svc.GetWorkload(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "name")))
	case "scale_workload":
		return wrap(svc.ScaleWorkload(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "name"), argInt(args, "replicas")))
	case "restart_workload":
		return wrap(svc.RestartWorkload(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "name")))
	case "update_workload_image":
		return wrap(svc.UpdateWorkloadImage(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "name"), argStr(args, "container"), argStr(args, "image")))
	case "rollback_deployment":
		return wrap(svc.RollbackDeployment(ctx, argStr(args, "namespace"), argStr(args, "name"), int64(argInt(args, "revision"))))
	case "trigger_cronjob":
		return wrap(svc.TriggerCronJob(ctx, argStr(args, "namespace"), argStr(args, "name")))
	case "suspend_cronjob":
		return wrap(svc.SuspendCronJob(ctx, argStr(args, "namespace"), argStr(args, "name"), argBool(args, "suspend")))
	case "list_hpas":
		return wrap(svc.ListHPAs(ctx, argStr(args, "namespace"), argStr(args, "keyword")))
	case "delete_workload":
		return wrap(svc.DeleteWorkload(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "name")))

	// pods
	case "list_pods":
		return wrap(svc.ListPods(ctx, argStr(args, "namespace"), argStr(args, "keyword"), argStr(args, "nodeName"), argStr(args, "labelSelector"), argInt(args, "limit")))
	case "get_pod":
		return wrap(svc.GetPod(ctx, argStr(args, "namespace"), argStr(args, "name")))
	case "get_pod_logs":
		return wrap(svc.GetPodLogs(ctx, argStr(args, "namespace"), argStr(args, "name"), argStr(args, "container"), argBool(args, "previous"), argInt(args, "tailLines"), argInt(args, "sinceSeconds"), argBool(args, "timestamps")))
	case "list_events":
		return wrap(svc.ListEvents(ctx, argStr(args, "namespace"), argStr(args, "eventType"), argInt(args, "limit")))
	case "exec_pod_command":
		return wrap(svc.ExecPodCommand(ctx, argStr(args, "namespace"), argStr(args, "name"), argStr(args, "container"), argStrSlice(args, "command"), argInt(args, "timeoutSeconds")))
	case "delete_pod":
		return wrap(svc.DeletePod(ctx, argStr(args, "namespace"), argStr(args, "name")))

	// network
	case "list_services":
		return wrap(svc.ListServices(ctx, argStr(args, "namespace"), argStr(args, "keyword")))
	case "get_service_endpoints":
		return wrap(svc.GetServiceEndpoints(ctx, argStr(args, "namespace"), argStr(args, "name")))
	case "list_ingresses":
		return wrap(svc.ListIngresses(ctx, argStr(args, "namespace"), argStr(args, "keyword")))
	case "list_network_policies":
		return wrap(svc.ListNetworkPolicies(ctx, argStr(args, "namespace"), argStr(args, "keyword")))

	// configs
	case "list_configmaps":
		return wrap(svc.ListConfigMaps(ctx, argStr(args, "namespace"), argStr(args, "keyword")))
	case "get_configmap":
		return wrap(svc.GetConfigMap(ctx, argStr(args, "namespace"), argStr(args, "name")))
	case "list_secrets":
		return wrap(svc.ListSecrets(ctx, argStr(args, "namespace"), argStr(args, "keyword")))
	case "list_storage":
		return wrap(svc.ListStorage(ctx, argStr(args, "kind"), argStr(args, "namespace")))

	// extensions
	case "list_crds":
		return wrap(svc.ListCRDs(ctx, argStr(args, "keyword")))
	case "list_custom_resources":
		return wrap(svc.ListCustomResources(ctx, argStr(args, "group"), argStr(args, "version"), argStr(args, "plural"), argStr(args, "namespace"), argStr(args, "keyword"), argInt(args, "limit")))
	case "list_helm_releases":
		return wrap(svc.ListHelmReleases(ctx, argStr(args, "namespace"), argStr(args, "keyword")))
	case "get_helm_release":
		return wrap(svc.GetHelmRelease(ctx, argStr(args, "namespace"), argStr(args, "name")))

	// release
	case "check_cluster_readiness":
		return wrap(svc.CheckClusterReadiness(ctx, argStr(args, "namespace"), argStrSlice(args, "workloads"), argInt(args, "minReadyNodes")))
	case "rollout_image_and_wait":
		return wrap(svc.RolloutImageAndWait(ctx, service.RolloutWaitInput{
			Kind:           argStr(args, "kind"),
			Namespace:      argStr(args, "namespace"),
			Name:           argStr(args, "name"),
			Container:      argStr(args, "container"),
			Image:          argStr(args, "image"),
			TimeoutSeconds: argInt(args, "timeoutSeconds"),
		}))
	case "get_resource_yaml":
		// ALWAYS strip managedFields and mask Secrets on MCP calls!
		res, err := svc.GetResourceManifest(ctx, argStr(args, "kind"), argStr(args, "namespace"), argStr(args, "name"), false, true)
		if err != nil {
			return TextResult(k8s.Redact(err.Error(), secrets...), true)
		}
		return TextResult(res.YAML, false)

	default:
		return TextResult(fmt.Sprintf("Unknown Kubernetes MCP tool: %s", tool), true)
	}
}

func argStr(args map[string]any, key string) string {
	v, ok := args[key]
	if !ok || v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return fmt.Sprint(v)
}

func argInt(args map[string]any, key string) int {
	v, ok := args[key]
	if !ok || v == nil {
		return 0
	}
	switch x := v.(type) {
	case float64:
		return int(x)
	case int:
		return x
	case int64:
		return int(x)
	default:
		return 0
	}
}

func argBool(args map[string]any, key string) bool {
	v, ok := args[key]
	if !ok || v == nil {
		return false
	}
	b, _ := v.(bool)
	return b
}

func argStrSlice(args map[string]any, key string) []string {
	v, ok := args[key]
	if !ok || v == nil {
		return nil
	}
	switch x := v.(type) {
	case []string:
		return x
	case []any:
		out := make([]string, 0, len(x))
		for _, item := range x {
			if s, ok := item.(string); ok && s != "" {
				out = append(out, s)
			}
		}
		return out
	default:
		return nil
	}
}
