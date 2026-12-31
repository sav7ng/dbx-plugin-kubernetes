# 需求摘要（v0.1.0 能力补齐）

- **R-14 / AC-14**：Pod `continue` 服务端分页与 `metrics.k8s.io` 实时 CPU/Mem 合并；Pod 详情展示 Env 引用/脱敏、探针、资源 Requests/Limits 与挂载卷。
- **R-15 / AC-15**：CronJob 暂停/恢复、Workload 多 Pod 聚合日志、Node 安全驱逐（`Eviction` 跳过 DaemonSet/镜像 Pod）与标签编辑。
- **R-16 / AC-16**：ConfigMap 新建与 Key 增删；TLS Secret 基于 `crypto/x509` 解析 `tls.crt` 过期时间与预警（不碰 `tls.key`）。
- **R-17 / AC-17**：从 YAML 新建资源（多文档 + Dry-Run 预检，禁止通用创建 Secret）与带行号/Tab 缩进的 `YamlCodeEditor`。
- **R-18 / AC-18**：HPA、NetworkPolicy、ResourceQuota 与 RBAC 只读视图，MCP 对齐 7 Toolsets / 38 Tools（保持 `0.1.0`）。
