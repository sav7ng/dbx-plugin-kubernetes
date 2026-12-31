package plugin

import (
	"context"
	"fmt"
	"time"

	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/k8s"
	"github.com/sav7ng/dbx-plugin-kubernetes/backend/internal/service"
)

func parseKubeconfigAction(lc lifecycleParams) (map[string]any, *k8s.APIError) {
	cfg := lc.Connection.ExternalConfig
	secrets := lc.Connection.ConnectionSecrets

	raw := strVal(secrets["kubeconfig_content"], "")
	baseDir := ""
	if raw == "" {
		path := strVal(cfg["kubeconfig_path"], "")
		if path == "" {
			return map[string]any{
				"success": false,
				"message": "请先选择 kubeconfig 文件或粘贴 YAML/JSON 内容",
			}, nil
		}
		var err *k8s.APIError
		raw, baseDir, err = k8s.LoadKubeconfigFile(path)
		if err != nil {
			return map[string]any{"success": false, "message": err.Message}, nil
		}
	}

	parsed, err := k8s.ParseKubeconfig(raw, strVal(cfg["kube_context"], ""), baseDir)
	if err != nil {
		return map[string]any{"success": false, "message": err.Message}, nil
	}

	ep := k8s.EndpointConfig{
		ServerURL:        parsed.Server,
		TunnelHost:       lc.Runtime.Host,
		TunnelPort:       lc.Runtime.Port,
		AuthMode:         "kubeconfig",
		ContextName:      parsed.ActiveContext,
		DefaultNamespace: firstNonEmpty(strVal(cfg["default_namespace"], ""), parsed.Namespace),
		BearerToken:      parsed.BearerToken,
		Username:         parsed.Username,
		Password:         parsed.Password,
		ClientCertPEM:    parsed.ClientCertPEM,
		ClientKeyPEM:     parsed.ClientKeyPEM,
		CACertPEM:        parsed.CACertPEM,
		InsecureTLS:      parsed.InsecureTLS || boolVal(cfg["skip_tls_verify"]),
		Timeout:          k8s.ClampTimeout(intVal(cfg["connect_timeout_secs"])),
		RawKubeconfig:    raw,
	}

	msg := fmt.Sprintf(
		"解析成功：context=%s，server=%s，auth=%s（共 %d 个 context）",
		parsed.ActiveContext, parsed.Server, parsed.AuthType, len(parsed.Contexts),
	)
	if client, cErr := k8s.NewClient(ep); cErr == nil {
		svc := service.New(client)
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if st, connErr := svc.Connect(ctx); connErr == nil {
			msg += fmt.Sprintf("；集群连通正常（%s）", st.GitVersion)
		} else {
			msg += "；连通性探测未通过：" + k8s.Redact(connErr.Message, ep.AllSecrets()...)
		}
	}

	return map[string]any{
		"success":        true,
		"message":        msg,
		"currentContext": parsed.CurrentContext,
		"activeContext":  parsed.ActiveContext,
		"contexts":       parsed.Contexts,
		"server":         parsed.Server,
		"namespace":      parsed.Namespace,
		"authType":       parsed.AuthType,
	}, nil
}

func firstNonEmpty(a, b string) string {
	if a != "" {
		return a
	}
	return b
}
