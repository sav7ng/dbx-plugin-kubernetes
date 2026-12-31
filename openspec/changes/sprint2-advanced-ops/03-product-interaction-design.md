# 产品与交互设计（Sprint 2）

- `/pods`、`PodDetailDrawer`、`WorkloadDetailDrawer` 为 Running Pod 提供「终端」与「转发」快捷入口。
- `/network` 新增第 3 个 Tab `Port Forwards` 管理活跃的本机回环转发（复制 `http://127.0.0.1:<port>`、停止转发），Services 行新增「转发」快捷入口。
- 新增侧栏路由 `/extensions`（Tabs：`CRDs` 与 `Helm Releases`），点击 CRD 弹出 CR 实例列表抽屉并支持只读 YAML；点击 Helm Release 弹出详情抽屉展示修订历史、Notes、脱敏 Values YAML 与资源索引表。
