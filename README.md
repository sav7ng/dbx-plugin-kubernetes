<p align="center">
    <a href="https://github.com/sav7ng/dbx-plugin-kubernetes" target="_blank" rel="noopener noreferrer">
        <img width="96" src="./assets/plugin.svg" alt="dbx-plugin-kubernetes logo" />
    </a>
</p>

<p align="center"><b>dbx-plugin-kubernetes</b>，面向 Kubernetes（1.24+）的 DBX 统一风格控制台与发版编排 MCP 桥接插件。</p>
<p align="center">
<a href="https://github.com/sav7ng/dbx-plugin-kubernetes/releases"><img alt="GitHub release" src="https://img.shields.io/github/release/sav7ng/dbx-plugin-kubernetes.svg?style=flat-square&include_prereleases" /></a>
<a href="https://github.com/sav7ng/dbx-plugin-kubernetes/commits"><img alt="GitHub last commit" src="https://img.shields.io/github/last-commit/sav7ng/dbx-plugin-kubernetes.svg?style=flat-square" /></a>
<a href="https://github.com/sav7ng/dbx-plugin-kubernetes/actions"><img alt="GitHub Workflow Status" src="https://img.shields.io/github/actions/workflow/status/sav7ng/dbx-plugin-kubernetes/ci.yml?branch=main&style=flat-square" /></a>
<a href="./LICENSE"><img alt="License" src="https://img.shields.io/github/license/sav7ng/dbx-plugin-kubernetes.svg?style=flat-square" /></a>
<img alt="Kubernetes 1.24+" src="https://img.shields.io/badge/Kubernetes-1.24%2B-0891b2?style=flat-square" />
<img alt="MCP 38 Tools" src="https://img.shields.io/badge/MCP-38%20Tools-0ea5e9?style=flat-square" />
<br />
<a href="https://dbxio.com">DBX 官网</a> ·
<a href="https://github.com/t8y2/dbx-store">DBX 插件商店</a> ·
<a href="#dbx-同系列插件">DBX 同系列插件</a> ·
<a href="https://github.com/sav7ng/dbx-plugin-kubernetes/releases">Releases</a> ·
<a href="https://github.com/sav7ng/dbx-plugin-kubernetes/issues">提交反馈</a>
</p>

---

## dbx-plugin-kubernetes 是什么？

`dbx-plugin-kubernetes` 是一款专为 [DBX](https://dbxio.com) 打造的开源 Kubernetes 原生插件，通过**零外部依赖的 Go Native Sidecar** 直接对接 [Kubernetes REST API](https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/)。无需离开 DBX，即可在统一风格的控制台内完成集群巡检、节点调度/驱逐/标签编辑、工作负载运维（扩缩容、滚动重启、更新镜像、版本回滚、CronJob 触发与暂停/恢复、HPA 监控、多 Pod 聚合日志）、Pod 分页与指标监控/实时日志/交互终端、Service/Ingress/NetworkPolicy 路由与本机端口转发、ConfigMap 增删改与 TLS 证书到期预警/默认掩码 Secret、存储/Quota/RBAC 治理视图、CRD / Helm v3 只读视图、带行号 `YamlCodeEditor` 与 YAML 新建/Diff 应用，并通过 **DBX MCP Server** 将 38 个工具安全暴露给 Claude Code、Cursor、Windsurf、DBX 内置 AI 助手与后续发版编排控制者插件。

- **Plugin ID**：`io.github.sav7ng.kubernetes`
- **External MCP Prefix**：`dbx_kubernetes__*`
- **Publisher**：`sav7ng`

## 界面预览

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/images/preview-light.png" alt="集群概览 · 浅色主题" width="100%" />
      <br /><sub><b>集群概览 · 浅色主题</b></sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/images/preview-dark.png" alt="集群概览 · 深色主题" width="100%" />
      <br /><sub><b>集群概览 · 深色主题</b></sub>
    </td>
  </tr>
</table>

<p align="center"><sub>点击任意预览图可查看高清原图。</sub></p>

## 快速开始

### 1. 安装插件

在 **DBX 插件中心（DBX Marketplace）** 中搜索 `sav7ng` 或 `Kubernetes` 一键安装正式签名版本，或前往 [GitHub Releases](https://github.com/sav7ng/dbx-plugin-kubernetes/releases) 下载对应平台与架构的 `.dbxp` 安装包：

| 平台 | 安装包目标 |
| :--- | :--- |
| Windows x64 | `windows-x64` |
| macOS Apple Silicon | `darwin-arm64` |
| macOS Intel | `darwin-x64` |
| Linux x64 | `linux-x64` |
| Linux ARM64 | `linux-arm64` |

**导入本地未签名开发包时，请先在 DBX 插件中心开启「允许安装未签名开发包」。请务必选择与当前操作系统匹配的 `.dbxp` 包，避免跨平台二进制无法启动。**

### 2. 配置集群连接

在 DBX 侧边栏新建 **Kubernetes** 连接，支持 3 种认证模式（均支持 DBX SSH 隧道并保留原 API Server TLS SNI）：

- **Kubeconfig（推荐默认）**：选择本地 `~/.kube/config` 或直接粘贴 YAML/JSON 内容，托管于 DBX Secret Store；支持点击「解析 Kubeconfig」自动校验上下文与连通性。
- **Bearer Token**：填写 API Server 地址、端口（默认 `6443`）、协议（默认 `https`；明文 `http` 仅限可信内网）与静态 Token，可选填入 CA 证书。
- **mTLS 客户端证书**：填写 PEM 或 base64 编码的客户端证书与私钥（托管于 DBX Secret Store），可选填入 CA 证书。

> 出于安全考虑，首版不支持执行 kubeconfig 中的外部 `exec` / `auth-provider` 命令插件；此类集群请改用静态 Token 或客户端证书。

### 3. 接入外部 AI（MCP）

在 DBX **设置 → MCP → 能力** 中找到 `Kubernetes` 插件，按需勾选工具组并授权 `read` / `write` / `full` 权限后，外部 AI 客户端即可通过 DBX MCP 直接调用 `dbx_kubernetes__*` 工具：

- 巡检与排障：`dbx_kubernetes__get_cluster_overview`、`dbx_kubernetes__list_nodes`、`dbx_kubernetes__list_pods`、`dbx_kubernetes__get_pod_logs`、`dbx_kubernetes__list_events`
- 工作负载与扩展：`dbx_kubernetes__list_workloads`、`dbx_kubernetes__scale_workload`、`dbx_kubernetes__restart_workload`、`dbx_kubernetes__list_crds`、`dbx_kubernetes__list_helm_releases`
- 发版编排原语：`dbx_kubernetes__check_cluster_readiness`、`dbx_kubernetes__rollout_image_and_wait`、`dbx_kubernetes__get_resource_yaml`

## 核心功能

**控制面板（Workbench）**：React 18 + Ant Design 5 + `MemoryRouter`，原生融合 DBX 浅/深色极简主题

- [x] **集群概览（`/`）**：4 项 KPI 卡片、零依赖 SVG Pod 状态环形图与双列节点资源条（无 Metrics Server 自动降级）、Kuboard 风格 `.k8s-node-grid` 紧凑节点网格、近期 Warning 事件与 SWR 缓存时间
- [x] **集群资源（`/cluster`）**：Nodes（Cordon/Uncordon、**安全驱逐 Drain** 确认、节点详情抽屉含 Labels 增删编辑/Taints/Conditions/Pods）、Namespaces（一键切换全局命名空间、新建弹窗）、**ResourceQuotas**、**RBAC（ServiceAccount / Role / ClusterRole）只读视图**、Events（Normal/Warning 筛选）
- [x] **工作负载（`/workloads`）**：Deployments / StatefulSets / DaemonSets / Jobs / CronJobs / **HPAs** 统一 Tabs；支持星标置顶、扩缩容、滚动重启、更新镜像、ReplicaSet 历史与回滚、手动触发与**暂停/恢复 CronJob**、**多 Pod 聚合日志**
- [x] **容器组（`/pods`）**：**`continue` 服务端分页与 `metrics.k8s.io` 实时 CPU/Mem 指标合并**、Phase/Node/关键字筛选与重启次数高亮；`PodDetailDrawer`（含 **Env 引用/脱敏、探针、Requests/Limits 与挂载卷**）；`PodLogDrawer` 实时日志抽屉；`PodExecDrawer` 交互式终端（纯 Go WebSocket `v4.channel.k8s.io` + `@xterm/xterm`，双通道推送/轮询与自动窗口适配）；重建 Pod 确认弹窗
- [x] **服务与路由（`/network`）**：Services（Endpoints 就绪数与地址详情抽屉、一键转发）、Ingresses 路由规则表、**NetworkPolicies 只读视图**与 **Port Forwards 本机回环端口转发管理**（严格绑定 `127.0.0.1`，支持 K8s < 1.30 `kubectl` 命令降级提示）
- [x] **配置与密钥（`/configs`）**：ConfigMaps **新建弹窗与 Key 增删编辑**；Secrets 列表无明文、**TLS Secret 基于 `crypto/x509` 解析 `tls.crt` 过期时间与预警标签**，详情页**所有值默认掩码 `••••••`**，仅支持单 Key 内存显隐与 Base64 解码
- [x] **存储资源（`/storage`）**：PVCs / PVs / StorageClasses
- [x] **扩展资源（`/extensions`）**：CRDs 与动态 Custom Resource 只读浏览（支持只读 YAML）；Helm v3 Release 历史、Notes、敏感键脱敏 Values YAML 与资源索引表（不返回 Secret 清单原文）
- [x] **通用 `YamlCodeEditor`、`CreateResourceModal` 与 `ResourceYamlDrawer`**：内置零 CDN 带行号与 Tab 2 空格缩进的 `YamlCodeEditor`；顶栏 **`+ YAML` 从模板/多文档新建资源**（支持 Server-Side Dry-Run 预检，**禁止通用创建 Secret**）；`ResourceYamlDrawer` 默认剥离 `managedFields`，基于 `js-yaml` 实现语法校验与变更 **Diff 预览确认后应用**
- [x] **连接与 MCP（`/mcp`）**：集群/Metrics/RBAC 自检诊断与 38 个 MCP 工具目录（支持 Toolset 筛选与一键复制）

**MCP 能力（7 Toolsets · 38 Tools）**：严格按最小权限分级，凭据永不经过模型

- [x] **只读（`read` · 26 个）**：标记 `readOnlyHint: true`，涵盖集群概览、节点、命名空间、**Quotas**、工作负载、**HPAs**、Pod/日志/事件、Service/Endpoints/Ingress/**NetworkPolicies**、ConfigMap/Secret 元数据、存储资源、CRD/Helm v3 只读查询、发版门禁检查与脱敏 YAML 获取
- [x] **读写流转（`write` · 8 个）**：支持节点 Cordon/Uncordon、工作负载扩缩容/滚动重启/更新镜像/Deployment 回滚、手动触发与**暂停/恢复 CronJob** 与发版同步等待原语
- [x] **高危操作（`full` · 4 个）**：涵盖 `drain_node`、`delete_workload`、`exec_pod_command`、`delete_pod`，默认受 DBX 高危权限管控

| Toolset | 说明 | 工具数量 |
| :--- | :--- | :---: |
| `cluster` | 集群概览、节点列表与详情、Cordon/Uncordon、`drain_node`（`full`）、命名空间、Quotas | 7 |
| `workloads` | 工作负载查询、扩缩容、滚动重启、更新镜像、回滚、CronJob 触发与暂停/恢复、HPAs、删除（`full`） | 10 |
| `pods` | Pod 列表/详情、脱敏日志、`exec_pod_command`（`full`，1–30s，64KB 脱敏）、事件、重建/删除（`full`） | 6 |
| `network` | Services、Endpoints 就绪地址、Ingresses 路由规则、NetworkPolicies | 4 |
| `configs` | ConfigMaps 读取、Secret 元数据与 Key 名（**零明文**）、PVC/PV/StorageClass | 4 |
| `extensions` | `list_crds`、`list_custom_resources`、`list_helm_releases`、`get_helm_release`（脱敏只读） | 4 |
| `release` | `check_cluster_readiness`、`rollout_image_and_wait`、`get_resource_yaml` | 3 |

**发版编排原语（面向未来 Manager 控制者插件）**：

| MCP 工具名 | 权限 | 用途 |
| :--- | :---: | :--- |
| `dbx_kubernetes__check_cluster_readiness` | `read` | 检查目标命名空间、工作负载与最少 Ready 节点数门禁，确认集群可安全发版 |
| `dbx_kubernetes__rollout_image_and_wait` | `write` | 更新容器镜像并等待滚动发布终态，返回副本状态与失败诊断信息 |
| `dbx_kubernetes__get_resource_yaml` | `read` | 获取指定资源 YAML（强制剥离/脱敏 `Secret` 的 `data` 与 `stringData`） |

## 安全加固基线

- [x] **零外部 Go 依赖**：`backend/go.mod` 仅依赖 Go 1.26 标准库，供应链审计面极简。
- [x] **Secret 零外泄**：MCP `list_secrets` 仅返回元数据与 key 名称；`get_resource_yaml` 强制将 `Secret` 的 `data`/`stringData` 替换为 `<REDACTED>`；Helm v3 与 CRD 只读视图对敏感值与 Secret 清单执行脱敏；工作台 Secrets 仅内存显隐。
- [x] **SSH 隧道 TLS SNI 保留与本机回环转发**：注入 `runtime.host`/`runtime.port` 时通过自定义 `DialContext` 拨号隧道并保留原 API Server `ServerName`；本机端口转发严格绑定 `127.0.0.1`。
- [x] **同源重定向、路径穿越与先脱敏再截断**：强制同源 `CheckRedirect`（10 跳）；`EncodeSegment` 拦截路径穿越与控制字符；`RedactAndTruncate` 结合 `AllSecrets()` 与 PEM/Bearer 正则先脱敏再截断。
- [x] **主题极性保护与 `SafeHtml` XSS 防护**：仅在 `auto` 模式透传经过亮度校验的宿主 token；富文本统一经 `dompurify` 3.5.2 + `DOMParser` 清洗。

## DBX 同系列插件

DBX 同系列插件开箱即用，统一融合 DBX 浅/深色主题与最小权限分级的 MCP 工具集，并支持通过 AI 客户端（DBX 内置 AI 助手、Claude Code、Cursor、Windsurf 等）跨插件联动编排，构建一站式研发协作与运维工作台。

| Logo | 插件 | 适用平台 | 核心能力 | MCP 工具 | 状态 |
| :---: | :--- | :--- | :--- | :---: | :---: |
| <a href="https://github.com/sav7ng/dbx-plugin-zentao"><img src="https://raw.githubusercontent.com/sav7ng/dbx-plugin-zentao/main/assets/plugin.svg" width="32" height="32" alt="dbx-plugin-zentao" /></a> | **[dbx-plugin-zentao](https://github.com/sav7ng/dbx-plugin-zentao)** | ZenTao 20.4+ | 我的地盘、工作报告、消息中心、需求/项目/执行/任务工时、Bug 跟踪 | 40 | 已上架 DBX Store |
| <a href="https://github.com/sav7ng/dbx-plugin-xxl-job"><img src="https://raw.githubusercontent.com/sav7ng/dbx-plugin-xxl-job/main/assets/plugin.svg" width="32" height="32" alt="dbx-plugin-xxl-job" /></a> | **[dbx-plugin-xxl-job](https://github.com/sav7ng/dbx-plugin-xxl-job)** | XXL-JOB 2.3.x / 2.4.0 / 3.x | 运行报表、任务调度、Cron 可视化、实时日志、GLUE 与发版编排 | 27 | 已上架 DBX Store |
| <a href="https://github.com/sav7ng/dbx-plugin-jenkins"><img src="https://raw.githubusercontent.com/sav7ng/dbx-plugin-jenkins/main/assets/plugin.svg" width="32" height="32" alt="dbx-plugin-jenkins" /></a> | **[dbx-plugin-jenkins](https://github.com/sav7ng/dbx-plugin-jenkins)** | Jenkins 2.x LTS / Weekly | Folder/Multibranch、参数化构建、Stage View、实时日志、发版门禁与波次触发 | 24 | 已上架 DBX Store |
| <a href="https://github.com/sav7ng/dbx-plugin-kubernetes"><img src="./assets/plugin.svg" width="32" height="32" alt="dbx-plugin-kubernetes" /></a> | **[dbx-plugin-kubernetes](https://github.com/sav7ng/dbx-plugin-kubernetes)**（当前项目） | Kubernetes 1.24+ | 集群/节点治理、工作负载/回滚/HPA、Pod 日志与终端、端口转发、YAML Diff、Helm/CRD 与发版门禁 | 38 | 已提交 DBX Store |
| <a href="https://github.com/sav7ng/dbx-plugin-release-flow"><img src="https://raw.githubusercontent.com/sav7ng/dbx-plugin-release-flow/main/assets/plugin.svg" width="32" height="32" alt="dbx-plugin-release-flow" /></a> | **[dbx-plugin-release-flow](https://github.com/sav7ng/dbx-plugin-release-flow)** | DBX MCP / 外部 MCP | 多 MCP 串联、YAML/可视化编排、人工确认卡点、SQLite 落盘与断点续跑 | MCP Client | 开发中 |
| 🧩 | **更多研发 / 运维插件** | — | 持续按统一体验与 MCP 联动规范扩展 | — | Coming Soon |

> **跨插件 AI 联动示例**：同时启用 `dbx-plugin-zentao`、`dbx-plugin-jenkins`、`dbx-plugin-kubernetes` 与 `dbx-plugin-xxl-job` 后，可在 AI 客户端一句话串联：**查询禅道待发布任务 → 触发 Jenkins 流水线并等待构建终态 → 执行 Kubernetes 集群门禁与安全滚动更新 → 校验执行器并启停/触发 XXL-JOB 任务、追踪日志 → 回写禅道任务状态、工时与今日日报**。

关注 [github.com/sav7ng](https://github.com/sav7ng) 获取后续同系列 DBX 插件更新。

## 本地开发与打包

```bash
# 1. Go Sidecar 单元测试（含竞态检查）与静态检查
cd backend && go test -v -race ./... && go vet ./...

# 2. 安装、校验并构建 React 工作台（输出到 ui/ 并打印 DBX_UI_BUILD_SUCCESS）
pnpm --dir ui-src install
pnpm --dir ui-src run typecheck
pnpm --dir ui-src run test
pnpm --dir ui-src run build

# 3. 打包当前平台的未签名候选 .dbxp 包
node scripts/package-target.mjs

# 4. 在 macOS/Linux 上交叉打包 Windows x64 本地测试包
node scripts/package-target.mjs --target windows-x64
```

**说明：`node scripts/package-target.mjs` 与 `@dbx-app/plugin-cli package .` 默认构建当前宿主机平台包；正式提交 DBX Store 时通过 `.github/workflows/plugin-release.yml` 在各原生 OS Runner 上分别构建。**

## 生态与相关资源

- **DBX 宿主仓库**：[t8y2/dbx](https://github.com/t8y2/dbx)
- **DBX 官方插件商店**：[t8y2/dbx-store](https://github.com/t8y2/dbx-store)
- **DBX 插件开发文档**：<https://dbxio.com/cn/docs/plugin-development>
- **Kubernetes API 文档**：<https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/>

## 许可证

[![license](https://img.shields.io/github/license/sav7ng/dbx-plugin-kubernetes.svg?style=flat-square)](./LICENSE)

`dbx-plugin-kubernetes` 使用 [Apache-2.0](./LICENSE) 协议开源，请遵守开源协议。

## 贡献

欢迎通过 [Issues](https://github.com/sav7ng/dbx-plugin-kubernetes/issues) 反馈问题或提交 Pull Request。提交改动前请确保以下校验全部通过：

1. `cd backend && go test -v -race ./... && go vet ./...`
2. `pnpm --dir ui-src run typecheck && pnpm --dir ui-src run test && pnpm --dir ui-src run build`
3. 严禁提交任何真实集群地址/内网 IP、kubeconfig、Bearer Token、客户端证书/私钥或 Secret 明文

<a href="https://github.com/sav7ng/dbx-plugin-kubernetes/graphs/contributors"><img src="https://contrib.rocks/image?repo=sav7ng/dbx-plugin-kubernetes" alt="Contributors" /></a>
