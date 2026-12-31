# 需求复杂度评估

## 1. Change 元信息

| 字段 | 内容 |
|------|------|
| Change ID | `bootstrap-kubernetes-plugin-mvp` |
| 需求标题 | 初始化 `dbx-plugin-kubernetes` 插件 MVP 与自定义 OpenSpec 工作流 |
| 起草日期 | 2026-12-31 |
| 评估人 | sav7ng / AI 协作 |

## 2. 需求概览

参考 `dbx-plugin-zentao`、`dbx-plugin-xxl-job`、`dbx-plugin-jenkins` 的统一规范，建立项目本地 OpenSpec 自定义工作流 `kubernetes-plugin-workflow`，并实现对接 Kubernetes REST API 的完整 DBX 原生插件（零外部依赖 Go Native Sidecar + React 18 / Ant Design 5 工作台 + 28 工具 MCP 桥接 + Release 编排原语 + `.dbxp` 打包与品牌资产校验）。

## 3. 前置门禁结论

- 结论：允许继续生成 `01-requirements-summary.md`
- Review Mode：`full`
- 主要原因：新插件首次立项，涉及 `manifest.json` 契约、多模式认证（Kubeconfig/Token/mTLS）、SSH 隧道 SNI、安全红线、28 个 MCP 工具、8 大前端视图与跨仓库品牌登记同步。

## 4. 来源与裁决

1. 用户指令与已确认的 4 项架构决策（最高优先级）：零外部 Go 依赖、首版不含交互式 Pod `exec` 与高危删除 UI、同步更新父目录品牌文件、本地初始化 git 拉取 `LICENSE`（不自动推送）。
2. DBX 官方插件开发文档与 `manifest.schema.json`。
3. 兄弟插件 `dbx-plugin-jenkins` 工程实现与 `docs/brand-logo-spec.md`。
4. Kubernetes REST API 官方参考文档。

## 5. PLS 复杂度评估

| 维度 | 分值 | 依据 |
|------|------|------|
| Point | 4 | 新建全套 K8s 模块（概览/集群/工作负载/Pod/网络/配置/存储/MCP） |
| Line | 5 | 跨越 Manifest、Go Sidecar、MCP、React Workbench 与打包 CI |
| Surface | 5 | 对外暴露 28 个 MCP 工具与 DBX Store 安装契约 |
| Risk | 4 | 涉及 Kubeconfig/mTLS 凭据安全、Secret 零外泄、RBAC 降级与主题极性 |

- PLS Score = P + 2L + 3S + R = 4 + 10 + 15 + 4 = **33**
- 等级：**C5**
- 置信度：高

## 6. DBX 插件影响面检查

| 影响面 | 是否涉及 | 说明 |
|--------|----------|------|
| `manifest.json` / Kubeconfig 权限 / 连接字段（默认 `https:6443`） | 是 | 支持 `kubeconfig`/`token`/`client_cert` 与 `parse-kubeconfig` 动作 |
| Go Sidecar / JSON-RPC 路由（零外部依赖） | 是 | 纯 Go 1.26 标准库实现 REST/TLS/YAML/JSON-RPC |
| Kubernetes REST API / 分页上限 / Metrics 降级 / RBAC 403 | 是 | `limit` 默认 200/上限 500，无 Metrics 降级，403 写入 `partialErrors` |
| MCP 28 工具清单与 `read`/`write`/`full` 权限 | 是 | 6 Toolsets / 28 Tools，含 `readOnlyHint`/`destructiveHint` |
| Release Manager 发版编排原语兼容 | 是 | `check_cluster_readiness`、`rollout_image_and_wait`、`get_resource_yaml` |
| React + Ant Design 5 工作台 UI / 全局 Namespace / YAML Diff / Pod 日志 | 是 | 8 大路由模块 + 共享详情/日志/YAML 抽屉 |
| 明暗主题极性校验 / `zh-CN` & `en` 国际化 | 是 | `themeMode === 'auto'` 亮度极性守护与完整双语 |
| Secret Store / mTLS / 同源重定向 / 脱敏截断 / Secret 零外泄 / `SafeHtml` | 是 | 全链路安全基线 |
| DBX Store 元数据 / 五平台 `.dbxp` 打包 / 家族 Logo 校验 | 是 | `k8s` 极光青蓝，同步父目录 `verify-logos.mjs` |

## 7. 拆分建议

- Sprint 1（本次交付）：MVP 全模块观测 + 安全运维动作 + 28 MCP 工具 + 完整打包与校验。
- Sprint 2（后续规划）：WebSocket/SPDY 交互式 Pod `exec` 终端、Port-Forward 与 CRD/Helm 只读视图。

## 8. 自检清单

- [x] PLS 评分和 Review Mode 已给出
- [x] 阻断项已明确
- [x] DBX 插件专用影响面已逐项检查
- [x] 未硬编码真实 IP/内网地址或真实凭据
