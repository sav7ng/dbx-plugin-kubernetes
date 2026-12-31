# 发布摘要（v0.1.0 能力补齐）

## 1. 本次交付能力

- **Pod 分页、指标与详情增强**：`ListPodsPage`（`continue` 分页 + `metrics.k8s.io` 实时 CPU/Mem 合并）及 `PodDetailDrawer` Env/Probes/Requests/Limits/Mounts 展示。
- **工作负载与节点运维补齐**：CronJob 暂停/恢复、Workload 多 Pod 聚合日志（最多 5 个 Pod）、Node 安全驱逐（`policy/v1` Eviction，跳过 DaemonSet/镜像 Pod）与 Node Labels 增删编辑。
- **配置与密钥增强**：ConfigMap 新建与 Key 增删；TLS Secret 基于 `crypto/x509` 解析 `tls.crt` 过期时间与预警（不碰 `tls.key`）。
- **YAML 编辑与新建体验**：内置零 CDN `YamlCodeEditor`（行号 + Tab 2 空格缩进）与顶栏 `+ YAML` 多文档创建弹窗（`CreateResourceModal`，模板 + Server-Side Dry-Run 预检 + 阻断通用创建 Secret）。
- **治理只读视图与 MCP 扩展**：新增 HPA、NetworkPolicy、ResourceQuota 与 RBAC（ServiceAccount / Role / ClusterRole）只读视图；MCP 对齐 **7 Toolsets / 38 Tools**（`cluster: 7`、`workloads: 10`、`pods: 6`、`network: 4`、`configs: 4`、`extensions: 4`、`release: 3`；`read: 26`、`write: 8`、`full: 4`），插件版本保持 `0.1.0`。

## 2. 验证结论

引用 `09-verification-report.md`：OpenSpec Schema/Specs、Go 零依赖 `-race`/vet/build（23/23）、UI typecheck/test（15/15）/build、`0.1.0` `.dbxp` 打包（9 文件，SHA-256 `34cff82c...`）与全家族 Logo 校验（12/12）均通过；桌面端与真实集群联调待用户完成。
