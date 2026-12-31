# 产品与交互设计

## 1. 信息架构与导航路径

沿用 `abcy` Ant Design 5 统一壳层：左侧可折叠分组侧栏（`248px`）+ 顶部毛玻璃粘性导航栏（`54px`：面包屑、连接切换胶囊、**全局 Namespace 选择器**、K8s 版本、主题切换、刷新）+ 主内容区（`max-width: 1440px`）。

## 2. 页面/模块交互明细

| 路由/组件 | 入口 | 加载/空/错误/成功态 | 核心交互 | 高影响操作保护 |
|-----------|------|---------------------|----------|----------------|
| `/`（`DashboardPage`） | 侧栏「集群概览」 | SWR 缓存先行 + `Spin` / `Empty` / `Alert` (`partialErrors`) | 4 张 KPI、SVG Pod 环形图、双列资源条、`.k8s-node-grid` 节点网格、Warning Events | 只读展示 |
| `/cluster`（`ClusterPage`） | 侧栏「集群资源」 | `Table` loading / `Empty` / `Alert` | Tabs：`Nodes` / `Namespaces` / `Events`；切换全局 NS、节点详情抽屉 | Cordon/Uncordon `Popconfirm`、新建 NS `Modal` |
| `/workloads`（`WorkloadsPage`） | 侧栏「工作负载」 | 同上 | Tabs：`Deployments` / `StatefulSets` / `DaemonSets` / `Jobs` / `CronJobs`；置顶星标 | 扩缩容/更新镜像 `Modal`、重启/回滚/触发 `Popconfirm` |
| `/pods`（`PodsPage`） | 侧栏「容器组」 | 同上 | Phase/Node/关键字筛选、重启高亮、直开日志与详情抽屉 | 重建/删除 Pod `Modal` 确认 |
| `/network`（`NetworkPage`） | 侧栏「服务与路由」 | 同上 | Tabs：`Services`（含 Endpoints 抽屉）/ `Ingresses` | 只读 + YAML 编辑保护 |
| `/configs`（`ConfigsPage`） | 侧栏「配置与密钥」 | 同上 | Tabs：`ConfigMaps`（键值查看编辑）/ `Secrets`（默认掩码） | 保存变更确认弹窗 |
| `/storage`（`StoragePage`） | 侧栏「存储资源」 | 同上 | Tabs：`PVCs` / `PVs` / `StorageClasses` | 只读 + YAML 查看 |
| `/mcp`（`ConnectionMcpPage`） | 侧栏「连接与 MCP」 | 诊断态与空筛选提示 | 连接/Metrics/RBAC 自检、28 工具按 Toolset/关键字检索与复制 | 只读展示 |

## 3. 全局 Namespace、Secret 掩码与 YAML Diff 交互

- **全局 Namespace 选择器**：位于顶栏，默认 `All Namespaces`，支持关键字检索，选择后持久化至 `host.storage` 并自动刷新命名空间级视图。
- **Secret 掩码**：列表不返回明文；详情抽屉所有值默认渲染为 `••••••`，点击眼睛图标仅在组件内存中切换单 Key 显隐，并提供 Base64 解码切换，关闭抽屉即销毁明文状态。
- **YAML Diff Apply**：`ResourceYamlDrawer` 提供 `managedFields` 隐藏开关、编辑模式实时 `js-yaml` 校验，点击应用后弹出变更摘要 Diff 确认框。

## 4. 主题极性、双语（`zh-CN`/`en`）与无障碍

- 仅 `themeMode === 'auto'` 透传宿主 `themeTokens`，经 `parseColorLuminance` 校验极性，避免黑白拼接错乱。
- 全部文案支持 `zh-CN` / `en` 实时切换；交互图标按钮配备 `aria-label` 与 `Tooltip`；表格统一显式列宽、`scroll.x` 与 `ellipsis`。
