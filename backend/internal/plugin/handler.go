package plugin

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"sync"
	"time"

	dbxpluginsdk "github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/dbxsdk"
	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/mcp"
	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/service"
)

const (
	PluginID           = "io.github.sav7ng.kubernetes"
	apiCallTimeout     = 90 * time.Second
	waitCallMaxTimeout = 615 * time.Second
)

type Handler struct {
	mu       sync.RWMutex
	sessions map[string]*service.Service
	mcpPool  *mcp.Pool
}

func NewHandler() *Handler {
	return &Handler{
		sessions: map[string]*service.Service{},
		mcpPool:  mcp.NewPool(),
	}
}

func (h *Handler) Handle(
	_ dbxpluginsdk.RequestContext,
	method string,
	raw json.RawMessage,
	emitter *dbxpluginsdk.Emitter,
) (any, *dbxpluginsdk.PluginError) {
	params := map[string]any{}
	if len(raw) > 0 && string(raw) != "null" {
		if err := json.Unmarshal(raw, &params); err != nil {
			return nil, dbxpluginsdk.NewError(k8s.ErrInvalidParams, "无法解析请求参数")
		}
	}
	notify := func(name string, payload any) {
		if emitter != nil {
			_ = emitter.Event(name, payload)
		}
	}
	result, apiErr := h.Dispatch(method, params, notify)
	if apiErr != nil {
		return nil, dbxpluginsdk.NewError(apiErr.Code, apiErr.Error())
	}
	return result, nil
}

func (h *Handler) Dispatch(method string, params map[string]any, notify func(string, any)) (any, *k8s.APIError) {
	switch method {
	case "connection/test":
		return h.testConnection(params)
	case "connection/connect":
		return h.connect(params, notify)
	case "connection/disconnect":
		return h.disconnect(params, notify)
	case "connection/action":
		return h.action(params)
	case "mcp/tools":
		return mcp.ListResponse(), nil
	case "mcp/call":
		return h.callMCPTool(params)
	}

	svc, err := h.session(strVal(params["connectionId"], ""))
	if err != nil {
		return nil, err
	}
	timeout := apiCallTimeout
	if method == "k8s/release/rolloutAndWait" {
		timeout = waitCallMaxTimeout
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	switch method {
	case "k8s/status":
		return svc.Status(), nil
	case "k8s/reconnect":
		return svc.Reconnect(ctx)
	case "k8s/rbac/check":
		return map[string]any{"items": svc.RBACSelfCheck(ctx, strVal(params["namespace"], ""))}, nil

	// Dashboard
	case "k8s/dashboard/overview":
		return svc.Overview(ctx, strVal(params["namespace"], ""))

	// Cluster
	case "k8s/nodes/list":
		items, e := svc.ListNodes(ctx)
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/nodes/get":
		return svc.GetNode(ctx, strVal(params["name"], ""))
	case "k8s/nodes/cordon":
		return svc.CordonNode(ctx, strVal(params["name"], ""), boolVal(params["unschedulable"]))
	case "k8s/nodes/drain":
		return svc.DrainNode(ctx, strVal(params["name"], ""))
	case "k8s/nodes/updateLabels":
		labels, _ := params["labels"].(map[string]any)
		return svc.UpdateNodeLabels(ctx, strVal(params["name"], ""), labels)
	case "k8s/namespaces/list":
		items, e := svc.ListNamespaces(ctx)
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/namespaces/create":
		return svc.CreateNamespace(ctx, strVal(params["name"], ""), strMapVal(params["labels"]))
	case "k8s/events/list":
		items, e := svc.ListEvents(ctx, strVal(params["namespace"], ""), strVal(params["eventType"], ""), intVal(params["limit"]))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil

	// Workloads
	case "k8s/workloads/list":
		items, e := svc.ListWorkloads(ctx, strVal(params["kind"], "Deployment"), strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/workloads/get":
		return svc.GetWorkload(ctx, strVal(params["kind"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/workloads/scale":
		return svc.ScaleWorkload(ctx, strVal(params["kind"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""), intVal(params["replicas"]))
	case "k8s/workloads/restart":
		return svc.RestartWorkload(ctx, strVal(params["kind"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/workloads/updateImage":
		return svc.UpdateWorkloadImage(ctx, strVal(params["kind"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""), strVal(params["container"], ""), strVal(params["image"], ""))
	case "k8s/workloads/batchUpdateImage":
		var in struct {
			Items []k8s.BatchWorkloadImageItem `json:"items"`
		}
		if e := decodeMap(params, &in); e != nil {
			return nil, e
		}
		return svc.BatchUpdateWorkloadImages(ctx, in.Items)
	case "k8s/workloads/rollback":
		return svc.RollbackDeployment(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""), int64Val(params["revision"]))
	case "k8s/workloads/triggerCronJob":
		return svc.TriggerCronJob(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/workloads/suspendCronJob":
		return svc.SuspendCronJob(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""), boolVal(params["suspend"]))
	case "k8s/workloads/logs":
		return svc.GetWorkloadLogs(ctx, strVal(params["kind"], "Deployment"), strVal(params["namespace"], ""), strVal(params["name"], ""), intVal(params["tailLines"]))
	case "k8s/hpas/list":
		items, e := svc.ListHPAs(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/hpas/update":
		var in k8s.HPAUpdateItem
		if e := decodeMap(params, &in); e != nil {
			return nil, e
		}
		return svc.UpdateHPA(ctx, in)
	case "k8s/hpas/batchUpdate":
		var in struct {
			Items []k8s.HPAUpdateItem `json:"items"`
		}
		if e := decodeMap(params, &in); e != nil {
			return nil, e
		}
		return svc.BatchUpdateHPAs(ctx, in.Items)
	case "k8s/networkpolicies/list":
		items, e := svc.ListNetworkPolicies(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/quotas/list":
		items, e := svc.ListQuotas(ctx, strVal(params["namespace"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/rbac/list":
		items, e := svc.ListRBAC(ctx, strVal(params["kind"], "ServiceAccount"), strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil

	// Pods
	case "k8s/pods/list":
		items, e := svc.ListPods(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""), strVal(params["nodeName"], ""), strVal(params["labelSelector"], ""), intVal(params["limit"]))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/pods/listPage":
		return svc.ListPodsPage(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""), strVal(params["nodeName"], ""), strVal(params["labelSelector"], ""), strVal(params["continueToken"], ""), intVal(params["limit"]))
	case "k8s/pods/get":
		return svc.GetPod(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/pods/logs":
		return svc.GetPodLogs(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""), strVal(params["container"], ""), boolVal(params["previous"]), intVal(params["tailLines"]), intVal(params["sinceSeconds"]), boolVal(params["timestamps"]))
	case "k8s/pods/delete":
		return svc.DeletePod(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))

	// Container File Browser (Workbench-only, pure-Go exec transport)
	case "k8s/pods/files/list":
		return svc.ListPodFiles(ctx, strVal(params["namespace"], ""), strVal(params["pod"], ""), strVal(params["container"], ""), strVal(params["path"], "/"), boolVal(params["showHidden"]))
	case "k8s/pods/files/read":
		return svc.ReadPodFile(ctx, strVal(params["namespace"], ""), strVal(params["pod"], ""), strVal(params["container"], ""), strVal(params["path"], ""), intVal(params["maxBytes"]))
	case "k8s/pods/files/write":
		b64, _ := params["contentBase64"].(string)
		return svc.WritePodFile(ctx, strVal(params["namespace"], ""), strVal(params["pod"], ""), strVal(params["container"], ""), strVal(params["path"], ""), b64)
	case "k8s/pods/files/mkdir":
		return svc.MkdirPodFile(ctx, strVal(params["namespace"], ""), strVal(params["pod"], ""), strVal(params["container"], ""), strVal(params["path"], ""))
	case "k8s/pods/files/rename":
		return svc.RenamePodFile(ctx, strVal(params["namespace"], ""), strVal(params["pod"], ""), strVal(params["container"], ""), strVal(params["oldPath"], ""), strVal(params["newPath"], ""))

	// Interactive Pod Exec (WebSocket v4.channel.k8s.io)
	case "k8s/exec/start":
		var in service.ExecStartInput
		if e := decodeMap(params, &in); e != nil {
			return nil, e
		}
		return svc.StartExecSession(ctx, in, func(ev service.ExecOutputEvent) {
			if notify != nil {
				notify("k8s/exec/output", ev)
			}
		})
	case "k8s/exec/input":
		data, _ := params["data"].(string)
		if e := svc.WriteExecInput(strVal(params["sessionId"], ""), data); e != nil {
			return nil, e
		}
		return map[string]any{"success": true}, nil
	case "k8s/exec/resize":
		if e := svc.ResizeExecSession(strVal(params["sessionId"], ""), intVal(params["cols"]), intVal(params["rows"])); e != nil {
			return nil, e
		}
		return map[string]any{"success": true}, nil
	case "k8s/exec/poll":
		return svc.PollExecOutput(strVal(params["sessionId"], ""), int64Val(params["afterSeq"]))
	case "k8s/exec/close":
		svc.CloseExecSession(strVal(params["sessionId"], ""))
		return map[string]any{"success": true}, nil

	// Local Port-Forward (loopback 127.0.0.1 only)
	case "k8s/portforward/start":
		var in service.PortForwardInput
		if e := decodeMap(params, &in); e != nil {
			return nil, e
		}
		return svc.StartPortForward(ctx, in)
	case "k8s/portforward/list":
		return map[string]any{"items": svc.ListPortForwards()}, nil
	case "k8s/portforward/stop":
		if e := svc.StopPortForward(strVal(params["id"], "")); e != nil {
			return nil, e
		}
		return map[string]any{"success": true}, nil

	// Extensions: CRDs & Helm v3 (Read-Only)
	case "k8s/crds/list":
		items, e := svc.ListCRDs(ctx, strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/crds/resources":
		items, e := svc.ListCustomResources(ctx, strVal(params["group"], ""), strVal(params["version"], ""), strVal(params["plural"], ""), strVal(params["namespace"], ""), strVal(params["keyword"], ""), intVal(params["limit"]))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/crds/resourceYaml":
		return svc.GetCustomResourceManifest(ctx, strVal(params["group"], ""), strVal(params["version"], ""), strVal(params["plural"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""), boolVal(params["includeManagedFields"]))
	case "k8s/helm/list":
		items, e := svc.ListHelmReleases(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/helm/get":
		return svc.GetHelmRelease(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))

	// Network
	case "k8s/services/list":
		items, e := svc.ListServices(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/services/endpoints":
		return svc.GetServiceEndpoints(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/ingresses/list":
		items, e := svc.ListIngresses(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil

	// Configs & Storage
	case "k8s/configmaps/list":
		items, e := svc.ListConfigMaps(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/configmaps/get":
		return svc.GetConfigMap(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/configmaps/update":
		return svc.UpdateConfigMap(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""), strMapVal(params["data"]))
	case "k8s/configmaps/create":
		return svc.CreateConfigMap(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""), strMapVal(params["data"]))
	case "k8s/secrets/list":
		items, e := svc.ListSecrets(ctx, strVal(params["namespace"], ""), strVal(params["keyword"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil
	case "k8s/secrets/get":
		return svc.GetSecret(ctx, strVal(params["namespace"], ""), strVal(params["name"], ""))
	case "k8s/storage/list":
		items, e := svc.ListStorage(ctx, strVal(params["kind"], "pvc"), strVal(params["namespace"], ""))
		if e != nil {
			return nil, e
		}
		return map[string]any{"items": items}, nil

	// Resource YAML
	case "k8s/resource/get":
		return svc.GetResourceManifest(ctx, strVal(params["kind"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""), boolVal(params["includeManagedFields"]), boolVal(params["maskSecrets"]))
	case "k8s/resource/apply":
		manifest, _ := params["manifest"].(map[string]any)
		return svc.ApplyResourceManifest(ctx, strVal(params["kind"], ""), strVal(params["namespace"], ""), strVal(params["name"], ""), manifest, boolVal(params["dryRun"]))
	case "k8s/resource/create":
		manifest, _ := params["manifest"].(map[string]any)
		return svc.CreateResourceManifest(ctx, manifest, strVal(params["defaultNamespace"], ""), boolVal(params["dryRun"]))

	// Release orchestration primitives
	case "k8s/release/readiness":
		return svc.CheckClusterReadiness(ctx, strVal(params["namespace"], ""), strSliceVal(params["workloads"]), intVal(params["minReadyNodes"]))
	case "k8s/release/rolloutAndWait":
		var in service.RolloutWaitInput
		if e := decodeMap(params, &in); e != nil {
			return nil, e
		}
		return svc.RolloutImageAndWait(ctx, in)

	default:
		return nil, k8s.NewError(k8s.ErrMethodNotFound, "插件不支持该方法："+method)
	}
}

type lifecycleParams struct {
	Provider struct {
		ID           string `json:"id"`
		DatabaseType string `json:"databaseType"`
	} `json:"provider"`
	Connection struct {
		ID                string         `json:"id"`
		Name              string         `json:"name"`
		Host              string         `json:"host"`
		Port              int            `json:"port"`
		Username          string         `json:"username"`
		Password          string         `json:"password"`
		ExternalConfig    map[string]any `json:"external_config"`
		ConnectionSecrets map[string]any `json:"connection_secrets"`
	} `json:"connection"`
	Runtime struct {
		Host  string           `json:"host"`
		Port  int              `json:"port"`
		Proxy *k8s.ProxyConfig `json:"proxy,omitempty"`
	} `json:"runtime"`
	Action struct {
		ID string `json:"id"`
	} `json:"action"`
}

func applyRuntimeTransport(ep *k8s.EndpointConfig, lc lifecycleParams, authMode string) {
	if lc.Runtime.Proxy != nil && strings.TrimSpace(lc.Runtime.Proxy.Host) != "" && lc.Runtime.Proxy.Port > 0 {
		p := *lc.Runtime.Proxy
		p.Type = strings.TrimSpace(p.Type)
		p.Host = strings.TrimSpace(p.Host)
		ep.Proxy = &p
		ep.TunnelHost = ""
		ep.TunnelPort = 0
		return
	}
	rHost := strings.TrimSpace(lc.Runtime.Host)
	if rHost == "" || lc.Runtime.Port <= 0 {
		return
	}
	// A URL-formatted runtime.host is DBX echoing a direct API server URL, not a tunnel endpoint.
	if strings.Contains(rHost, "://") {
		return
	}
	// In non-kubeconfig modes without a proxy, DBX echoes connection.host/port for direct connections.
	if authMode != "kubeconfig" && strings.EqualFold(rHost, strings.TrimSpace(lc.Connection.Host)) && lc.Runtime.Port == lc.Connection.Port {
		return
	}
	ep.TunnelHost = rHost
	ep.TunnelPort = lc.Runtime.Port
}

func resolveEndpoint(lc lifecycleParams) (k8s.EndpointConfig, *k8s.APIError) {
	cfg := lc.Connection.ExternalConfig
	secrets := lc.Connection.ConnectionSecrets
	authMode := strings.ToLower(strings.TrimSpace(strVal(cfg["auth_mode"], "kubeconfig")))
	timeout := k8s.ClampTimeout(intVal(cfg["connect_timeout_secs"]))
	skipTLS := boolVal(cfg["skip_tls_verify"])
	defaultNS := strVal(cfg["default_namespace"], "")

	if authMode == "kubeconfig" {
		raw := strVal(secrets["kubeconfig_content"], "")
		baseDir := ""
		if raw == "" {
			kcPath := strVal(cfg["kubeconfig_path"], "")
			if kcPath == "" {
				return k8s.EndpointConfig{}, k8s.NewError(k8s.ErrInvalidParams, "请提供 kubeconfig 文件路径或粘贴 kubeconfig 内容")
			}
			var err *k8s.APIError
			raw, baseDir, err = k8s.LoadKubeconfigFile(kcPath)
			if err != nil {
				return k8s.EndpointConfig{}, err
			}
		}
		parsed, err := k8s.ParseKubeconfig(raw, strVal(cfg["kube_context"], ""), baseDir)
		if err != nil {
			return k8s.EndpointConfig{}, err
		}
		if defaultNS == "" {
			defaultNS = parsed.Namespace
		}
		ep := k8s.EndpointConfig{
			ServerURL:        parsed.Server,
			AuthMode:         "kubeconfig",
			ContextName:      parsed.ActiveContext,
			DefaultNamespace: defaultNS,
			BearerToken:      parsed.BearerToken,
			Username:         parsed.Username,
			Password:         parsed.Password,
			ClientCertPEM:    parsed.ClientCertPEM,
			ClientKeyPEM:     parsed.ClientKeyPEM,
			CACertPEM:        parsed.CACertPEM,
			InsecureTLS:      parsed.InsecureTLS || skipTLS,
			Timeout:          timeout,
			RawKubeconfig:    raw,
		}
		applyRuntimeTransport(&ep, lc, "kubeconfig")
		return ep, nil
	}

	scheme := strings.ToLower(strings.TrimSpace(strVal(cfg["scheme"], "https")))
	serverURL, err := k8s.BuildServerURL(scheme, lc.Connection.Host, lc.Connection.Port)
	if err != nil {
		return k8s.EndpointConfig{}, err
	}

	ep := k8s.EndpointConfig{
		ServerURL:        serverURL,
		AuthMode:         authMode,
		DefaultNamespace: defaultNS,
		InsecureTLS:      skipTLS,
		Timeout:          timeout,
	}
	applyRuntimeTransport(&ep, lc, authMode)

	if caRaw := strVal(cfg["ca_cert_pem"], ""); caRaw != "" {
		caBytes, dErr := k8s.DecodePEMOrBase64(caRaw)
		if dErr != nil {
			return k8s.EndpointConfig{}, k8s.NewError(k8s.ErrInvalidParams, "CA 证书格式无效")
		}
		ep.CACertPEM = caBytes
	}

	switch authMode {
	case "token":
		ep.BearerToken = strings.TrimSpace(strVal(secrets["bearer_token"], ""))
		if ep.BearerToken == "" {
			return k8s.EndpointConfig{}, k8s.NewError(k8s.ErrInvalidParams, "Bearer Token 不能为空")
		}
	case "client_cert":
		certBytes, cErr := k8s.DecodePEMOrBase64(strVal(secrets["client_cert_pem"], ""))
		if cErr != nil || len(certBytes) == 0 {
			return k8s.EndpointConfig{}, k8s.NewError(k8s.ErrInvalidParams, "客户端证书（client_cert_pem）无效或为空")
		}
		keyBytes, kErr := k8s.DecodePEMOrBase64(strVal(secrets["client_key_pem"], ""))
		if kErr != nil || len(keyBytes) == 0 {
			return k8s.EndpointConfig{}, k8s.NewError(k8s.ErrInvalidParams, "客户端私钥（client_key_pem）无效或为空")
		}
		ep.ClientCertPEM = certBytes
		ep.ClientKeyPEM = keyBytes
	default:
		return k8s.EndpointConfig{}, k8s.NewError(k8s.ErrInvalidParams, "不支持的认证模式："+authMode)
	}
	return ep, nil
}

func (h *Handler) testConnection(params map[string]any) (any, *k8s.APIError) {
	var lc lifecycleParams
	if err := decodeMap(params, &lc); err != nil {
		return map[string]any{"success": false, "message": err.Error()}, nil
	}
	cfg, err := resolveEndpoint(lc)
	if err != nil {
		return map[string]any{"success": false, "message": err.Error()}, nil
	}
	client, cErr := k8s.NewClient(cfg)
	if cErr != nil {
		return map[string]any{"success": false, "message": "初始化 HTTP/TLS 客户端失败：" + k8s.Redact(cErr.Error(), cfg.AllSecrets()...)}, nil
	}
	svc := service.New(client)
	ctx, cancel := context.WithTimeout(context.Background(), cfg.Timeout)
	defer cancel()
	st, connErr := svc.Connect(ctx)
	if connErr != nil {
		return map[string]any{"success": false, "message": k8s.Redact(connErr.Error(), svc.Client().AllSecrets()...)}, nil
	}
	metricsNote := "Metrics API 未安装（将自动降级展示分配率）"
	if st.MetricsAvailable {
		metricsNote = "Metrics API 可用"
	}
	return map[string]any{
		"success": true,
		"message": fmt.Sprintf("连接成功：%s（Kubernetes %s，认证：%s，%s）", cfg.ServerURL, st.GitVersion, st.AuthMode, metricsNote),
	}, nil
}

func (h *Handler) connect(params map[string]any, notify func(string, any)) (any, *k8s.APIError) {
	var lc lifecycleParams
	if err := decodeMap(params, &lc); err != nil {
		return nil, err
	}
	connID := strings.TrimSpace(lc.Connection.ID)
	if connID == "" {
		return nil, k8s.NewError(k8s.ErrInvalidParams, "缺少连接 ID")
	}
	cfg, err := resolveEndpoint(lc)
	if err != nil {
		return nil, err
	}
	client, cErr := k8s.NewClient(cfg)
	if cErr != nil {
		return nil, k8s.NewError(k8s.ErrUpstream, "初始化 HTTP/TLS 客户端失败："+k8s.Redact(cErr.Error(), cfg.AllSecrets()...))
	}
	svc := service.New(client)
	ctx, cancel := context.WithTimeout(context.Background(), cfg.Timeout)
	defer cancel()
	st, connErr := svc.Connect(ctx)
	if connErr != nil {
		return nil, k8s.NewError(connErr.Code, k8s.Redact(connErr.Error(), svc.Client().AllSecrets()...))
	}

	h.mu.Lock()
	prev := h.sessions[connID]
	h.sessions[connID] = svc
	h.mu.Unlock()
	if prev != nil && prev != svc {
		prev.Close()
	}
	h.mcpPool.Evict(connID)

	if notify != nil {
		notify("k8s/connectionChanged", map[string]any{
			"connectionId": connID,
			"state":        "connected",
			"status":       st,
		})
	}
	return map[string]any{
		"success": true,
		"message": fmt.Sprintf("已连接 %s（%s）", cfg.ServerURL, st.GitVersion),
		"status":  st,
	}, nil
}

func (h *Handler) disconnect(params map[string]any, notify func(string, any)) (any, *k8s.APIError) {
	connID := strVal(params["connectionId"], "")
	if connID == "" {
		if connMap, ok := params["connection"].(map[string]any); ok {
			connID = strVal(connMap["id"], "")
		}
	}
	h.mu.Lock()
	svc := h.sessions[connID]
	delete(h.sessions, connID)
	h.mu.Unlock()
	if svc != nil {
		svc.Close()
	}
	h.mcpPool.Evict(connID)
	if notify != nil {
		notify("k8s/connectionChanged", map[string]any{
			"connectionId": connID,
			"state":        "disconnected",
		})
	}
	return map[string]any{"success": true}, nil
}

func (h *Handler) action(params map[string]any) (any, *k8s.APIError) {
	var lc lifecycleParams
	if err := decodeMap(params, &lc); err != nil {
		return nil, err
	}
	switch lc.Action.ID {
	case "parse-kubeconfig":
		return parseKubeconfigAction(lc)
	default:
		return nil, k8s.NewError(k8s.ErrInvalidParams, "未知连接动作："+lc.Action.ID)
	}
}

func (h *Handler) callMCPTool(params map[string]any) (any, *k8s.APIError) {
	lcMap, ok := params["lifecycle"].(map[string]any)
	if !ok {
		return mcp.TextResult("Missing connection lifecycle payload", true), nil
	}
	var lc lifecycleParams
	if err := decodeMap(lcMap, &lc); err != nil {
		return mcp.TextResult("Invalid lifecycle payload: "+err.Error(), true), nil
	}
	cfg, err := resolveEndpoint(lc)
	if err != nil {
		return mcp.TextResult(err.Error(), true), nil
	}
	toolName := strVal(params["tool"], "")
	timeout := apiCallTimeout
	if toolName == "rollout_image_and_wait" {
		timeout = waitCallMaxTimeout
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	svc, connErr := h.mcpPool.GetOrCreate(ctx, lc.Connection.ID, cfg)
	if connErr != nil {
		return mcp.TextResult(k8s.Redact(connErr.Error(), cfg.AllSecrets()...), true), nil
	}
	args, _ := params["arguments"].(map[string]any)
	return mcp.Call(ctx, svc, toolName, args), nil
}

func (h *Handler) session(connID string) (*service.Service, *k8s.APIError) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if connID != "" {
		if svc, ok := h.sessions[connID]; ok {
			return svc, nil
		}
	}
	return nil, k8s.NewError(k8s.ErrNoSession, "Kubernetes 连接会话已失效，请在侧边栏重新打开该连接")
}

func decodeMap(m map[string]any, target any) *k8s.APIError {
	encoded, err := json.Marshal(m)
	if err != nil {
		return k8s.NewError(k8s.ErrInvalidParams, "无法解析参数")
	}
	if err := json.Unmarshal(encoded, target); err != nil {
		return k8s.NewErrorWithDetail(k8s.ErrInvalidParams, "参数格式错误", err.Error())
	}
	return nil
}

func strVal(v any, fallback string) string {
	switch x := v.(type) {
	case string:
		if strings.TrimSpace(x) != "" {
			return strings.TrimSpace(x)
		}
	case float64:
		return strconv.Itoa(int(x))
	}
	return fallback
}

func intVal(v any) int {
	return int(int64Val(v))
}

func int64Val(v any) int64 {
	switch x := v.(type) {
	case int:
		return int64(x)
	case int64:
		return x
	case float64:
		return int64(x)
	case string:
		n, _ := strconv.ParseInt(strings.TrimSpace(x), 10, 64)
		return n
	default:
		return 0
	}
}

func boolVal(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case string:
		return strings.EqualFold(x, "true") || x == "1"
	case float64:
		return x != 0
	default:
		return false
	}
}

func strSliceVal(v any) []string {
	switch x := v.(type) {
	case []string:
		return x
	case []any:
		out := make([]string, 0, len(x))
		for _, item := range x {
			if s, ok := item.(string); ok {
				if trimmed := strings.TrimSpace(s); trimmed != "" {
					out = append(out, trimmed)
				}
			}
		}
		return out
	default:
		return nil
	}
}

func strMapVal(v any) map[string]string {
	if v == nil {
		return nil
	}
	out := map[string]string{}
	switch x := v.(type) {
	case map[string]string:
		return x
	case map[string]any:
		for k, val := range x {
			name := strings.TrimSpace(k)
			if name == "" || val == nil {
				continue
			}
			out[name] = fmt.Sprintf("%v", val)
		}
	}
	return out
}
