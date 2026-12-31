# 实现设计

## 1. 整体架构与分层边界

```
DBX Host (Connection Form / Sandboxed Workbench / MCP Server)
  └── stdio-jsonl (JSON-RPC 2.0 v1)
        └── bin/dbx-kubernetes (Go 1.26, zero external dependencies)
              ├── internal/dbxsdk   JSON-RPC v1 传输与握手
              ├── internal/plugin   连接生命周期、parse-kubeconfig、RPC 路由
              ├── internal/mcp      6 toolsets · 28 tools 注册表与会话池
              ├── internal/service  聚合/集群/工作负载/Pod/网络/配置/资源/Release 原语
              └── internal/k8s      REST 客户端、Kubeconfig 解析、TLS/mTLS/SNI、YAML、脱敏
```

## 2. Go Sidecar（`backend/`，零外部依赖）

- **`internal/dbxsdk`**：沿用 `dbx-plugin-jenkins` 的 DBX JSON-RPC v1 Go SDK。
- **`internal/k8s`**：
  - `config.go`：端点配置规范化、`ClampTimeout`、`EncodeSegment` 路径安全校验、`AllSecrets()`。
  - `kubeconfig.go`：标准库解析 JSON 与缩进格式 YAML Kubeconfig，支持 base64 `*-data` 解码、本地 `kubeconfig_path` 限大小（2MB）读取，明确拒绝 `exec` / `auth-provider`。
  - `client.go`：TLS/CA/mTLS 客户端构造；当提供 `runtime.host`/`runtime.port` 时，通过自定义 `DialContext` 连接隧道同时保留 `tls.Config.ServerName`；强制同源 `CheckRedirect`（10 跳）；统一分页 `limit`（默认 200、上限 500）与 K8s `Status` 错误映射。
  - `errors.go`：`Redact` / `RedactAndTruncate` 先脱敏再截断（覆盖 Bearer Token、Basic Auth、PEM 私钥与 `AllSecrets()`）。
  - `yaml.go`：纯 Go JSON/map → YAML 序列化、`StripManagedFields` 与 `MaskSecretObject`。
- **`internal/service`**：
  - `dashboard.go`：并发拉取各核心资源，单模块 RBAC 403 记录至 `partialErrors`，无 Metrics Server 时标记 `metricsAvailable: false` 优雅降级。
  - `workloads.go`：`ScaleWorkload`（0..200）、`RestartWorkload`（patch `restartedAt`）、`UpdateWorkloadImage`、`RollbackDeployment`（查找指定 ReplicaSet 模板回写）、`TriggerCronJob`（从 CronJob `jobTemplate` 创建 Job）。
  - `pods.go`：`GetPodLogs`（上限 512KB，`tailLines` 1..2000，经过 `RedactAndTruncate`）。
  - `release.go`：`CheckClusterReadiness`（API + Ready 节点 + 目标工作负载）与 `RolloutImageAndWait`（最长 600s 轮询直至 rollout 达标或附加异常 Pod 事件与脱敏日志尾）。
- **`internal/mcp`**：6 toolsets / 28 tools，无状态 `Pool` 按 `connectionId + config fingerprint` 复用会话。
- **`internal/plugin`**：分发 `connection/*`、`mcp/*` 与全量 `k8s/*` 方法。

## 3. 前端工作台（`ui-src/`）

- `bridge/dbx.ts`（前缀 `k8s:`）、`theme/theme.ts`（极性校验）、`context/WorkbenchContext.tsx`（多集群切换、全局 Namespace 持久化、共享抽屉控制器）。
- 8 个业务页面 + 通用抽屉（`PodLogDrawer`、`ResourceYamlDrawer`、`WorkloadDetailDrawer`、`PodDetailDrawer`、`NodeDetailDrawer`）。
- 构建产出到 `ui/`，配置 `base: "./"`，脚本打印 `DBX_UI_BUILD_SUCCESS`。

## 4. 关键数据流与失败降级策略

- **Overview 降级**：并发子请求独立捕获 403/404，仅将缺失模块记入 `partialErrors`。
- **Metrics 降级**：探测 `/apis/metrics.k8s.io/v1beta1/nodes` 失败时，前端自动展示 Allocatable / Requests 或节点数信息。
- **YAML Apply**：前端 `js-yaml` 解析并计算变更摘要后发送 JSON 对象到 `k8s/resource/apply`，后端按资源白名单校验后提交。
