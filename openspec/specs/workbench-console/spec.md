# workbench-console Specification

## Purpose
定义 `dbx-plugin-kubernetes` 沙箱工作台的 9 大模块布局、全局 Namespace 切换、实时 Pod 日志、交互式 Pod 终端、本机回环端口转发、CRD/Helm v3 只读视图、Secret 掩码、YAML Diff 编辑应用、主题极性保护与富文本 XSS 安全规范。

## Requirements

### Requirement: 沙箱路由、安全渲染与主题极性保护
前端工作台 MUST 运行在 DBX 沙箱内，使用 `MemoryRouter`、`base: "./"`，禁止原生弹窗与外部 CDN；外部 HTML 经 `SafeHtml` 清洗渲染；仅在 `themeMode === 'auto'` 时透传经亮度极性校验的宿主 `themeTokens`。

#### Scenario: 宿主 token 与目标明暗极性不匹配时回退
- **WHEN** 用户手动切换 `light` / `dark` 或宿主 token 亮度与当前明暗模式冲突
- **THEN** `buildAdminTheme` MUST 拒绝异常表面/边框/主色 token，保持高对比度统一视觉层级

### Requirement: 模块化 Kubernetes 工作台与全局命名空间
工作台 MUST 提供集群概览（`/`）、集群资源（`/cluster`）、工作负载（`/workloads`）、容器组（`/pods`）、服务与路由（`/network`，含 `Port Forwards`）、配置与密钥（`/configs`）、存储资源（`/storage`）、扩展资源（`/extensions`，CRDs 与 Helm v3 只读视图）与连接与 MCP（`/mcp`）九个模块视图，并在顶栏提供全局 Namespace 切换器。

#### Scenario: 集群概览 SWR 缓存与 Metrics 优雅降级
- **WHEN** 用户打开集群概览且集群未安装 `metrics.k8s.io/v1beta1` 或部分资源触发 RBAC 403
- **THEN** 页面 MUST 优先展示缓存数据与右上角缓存时间，并将指标图优雅降级为 Requests/Allocatable，同时在提示条展示 `partialErrors` 而不阻断页面加载

#### Scenario: Secret 值默认掩码与按需内存显隐
- **WHEN** 用户在配置与密钥页查看 Secret 详情
- **THEN** 所有值 MUST 默认显示为掩码占位符，仅在用户主动点击单 Key 显隐时在内存中临时展示，绝不写入日志或持久化缓存

### Requirement: 高影响操作确认与危险边界
工作台 SHALL NOT 设置顶栏只读锁定开关，也不提供删除 Namespace、Node 或 Deployment 的 UI 入口；扩缩容、滚动重启、更新镜像、回滚、触发 CronJob、Cordon/Uncordon、重建 Pod 与 YAML Apply MUST 经 Ant Design `Modal` 或 `Popconfirm` 二次确认。

#### Scenario: YAML 编辑应用前展示 Diff 确认
- **WHEN** 用户在 `ResourceYamlDrawer` 修改资源 YAML 并点击应用
- **THEN** 系统 MUST 先通过 `js-yaml` 校验语法有效性，再弹出变更 Diff 预览确认框，确认后才调用 `k8s/resource/apply`

### Requirement: 交互式终端、本机端口转发与扩展只读视图
工作台 MUST 支持基于 WebSocket `v4.channel.k8s.io` 的 Pod 交互式终端抽屉（`PodExecDrawer`）、仅绑定 `127.0.0.1` 的本机 Port-Forward 与 CRD/Helm v3 只读视图。

#### Scenario: 本机端口转发仅绑定回环地址并优雅降级
- **WHEN** 用户发起 Port-Forward 且集群支持 WebSocket portforward
- **THEN** Sidecar MUST 仅监听 `127.0.0.1:<localPort>` 并在连接断开时关闭全部转发监听器；若 API Server 不支持 WebSocket portforward（如 Kubernetes < 1.30），MUST 返回可直接复制执行的 `kubectl port-forward` 命令指引

#### Scenario: Helm v3 详情脱敏敏感 Values 与 Secret 清单
- **WHEN** 用户查看 Helm Release 详情
- **THEN** 系统 MUST 解压（上限 4MB）并递归脱敏包含 `password`/`secret`/`token`/`key`/`cert` 的 Values 字段，资源清单索引仅提取 `{ apiVersion, kind, namespace, name }` 而不回显 Secret 原文
