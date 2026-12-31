# 需求摘要

## 1. Change 元信息

| 字段 | 内容 |
|------|------|
| Change ID | `bootstrap-kubernetes-plugin-mvp` |
| 复杂度等级 | C5（Review Mode: `full`） |
| 关联评估 | `00-requirement-complexity.md` |

## 2. 目标与背景

构建 `dbx-plugin-kubernetes` 插件 v0.1.0，在 DBX 中以与 `zentao` / `xxl-job` / `jenkins` 完全一致的视觉、架构与 MCP 规范接入 Kubernetes 集群，同时沉淀项目本地 `kubernetes-plugin-workflow` 自定义 OpenSpec 工作流。

## 3. 来源优先级裁决

用户已确认决策 > DBX `manifest.schema.json` 契约 > `sav7ng` 家族品牌与安全规范 > Kubernetes REST API 规范。

## 4. 范围边界

### 4.1 包含（In Scope）

- 自定义 OpenSpec 工作流 `kubernetes-plugin-workflow`（00–10 模板、5 条规则、4 个技能、5 个基线规格）。
- 多模式连接与认证（Kubeconfig 文件/粘贴 YAML/JSON、Bearer Token、mTLS 客户端证书）及 SSH 隧道 TLS SNI 透传。
- 8 大工作台视图：集群概览、集群资源、工作负载、容器组、服务与路由、配置与密钥、存储资源、连接与 MCP。
- 安全高频运维动作：扩缩容、滚动重启、更新镜像、回滚 Deployment、触发 CronJob、Cordon/Uncordon Node、新建 Namespace、Pod 日志、ConfigMap 编辑、Secret 默认掩码按需显隐、YAML 查看与 Diff 确认 Apply、Pod 删除重建。
- 6 个 Toolsets、28 个 MCP 工具及 Release 编排原语。
- 确定性 `.dbxp` 打包、GitHub Actions CI/Release 配置与父目录家族 Logo 注册同步。

### 4.2 不包含（Out of Scope）

- WebSocket/SPDY 交互式 Pod 终端 `exec` 与端口转发（Sprint 2）。
- 顶栏只读锁定开关。
- UI 端删除 Namespace / Node / Deployment 等高危破坏入口。
- 自动向远端执行 `git push`。

## 5. 功能需求（R-xx）

| ID | 需求描述 | 优先级 | 对应 AC |
|----|----------|--------|---------|
| R-01 | 建立项目本地 `kubernetes-plugin-workflow` OpenSpec 工作流、rules 与 skills | P0 | AC-01 |
| R-02 | 支持 Kubeconfig（YAML/JSON）、Bearer Token、mTLS 认证与 SSH 隧道 SNI 透传 | P0 | AC-02 |
| R-03 | 强制同源重定向、路径段校验、`RedactAndTruncate` 脱敏与 Secret 零外泄 | P0 | AC-03 |
| R-04 | 提供 8 大工作台视图、全局 Namespace 切换、主题极性保护与中英文切换 | P0 | AC-04 |
| R-05 | 提供 Pod 实时日志抽屉、Secret 掩码查看、YAML Diff 确认应用与高影响操作二次确认 | P0 | AC-05 |
| R-06 | 暴露 6 Toolsets / 28 个 MCP 工具并保持与 `manifest.json` 严格一致 | P0 | AC-06 |
| R-07 | 提供 `check_cluster_readiness`、`rollout_image_and_wait`、`get_resource_yaml` 编排原语 | P0 | AC-07 |
| R-08 | 交付极光青蓝 `sav7ng-ceramic-halo` Logo、确定性 `.dbxp` 打包与 CI/CD | P0 | AC-08 |

## 6. 验收标准（AC-xx）

| ID | 验收口径（可观察/可验证） | 验证方式 |
|----|---------------------------|----------|
| AC-01 | `openspec schema validate kubernetes-plugin-workflow` 与 `openspec validate --specs --strict` 零错误通过 | 自动化校验 |
| AC-02 | YAML/JSON Kubeconfig 解析正确、`user.exec` 给出明确提示、SSH 隧道保留 TLS SNI | Go 单元测试 |
| AC-03 | 跨源重定向被拒绝不泄露 Token、非法路径段返回 `ErrInvalidParams`、错误/日志先脱敏再截断、MCP/YAML 屏蔽 Secret | Go 单元测试 |
| AC-04 | 前端 `typecheck`、`test`（含 `theme.test.ts`）与 `build` 全过，产出相对路径 `./assets/` 与 `DBX_UI_BUILD_SUCCESS` | UI 测试与构建 |
| AC-05 | Pod 日志支持容器/previous/tail/过滤/下载；Secrets 默认掩码；YAML 应用前经语法校验与 Diff 确认 | 代码核查与手工验收 |
| AC-06 | `TestManifestMCPParityAndSchema` 通过（6 toolsets / 28 tools / 注解与无凭据字段） | Go 单元测试 |
| AC-07 | `TestReleaseOrchestrationPrimitivesViaMCP` 通过，覆盖门禁阻塞与滚动更新等待/失败诊断 | Go 单元测试 |
| AC-08 | `.dbxp` 排除开发目录且含 `checksums.json`；`node ../scripts/verify-logos.mjs` 全项 `PASS` | 打包与脚本校验 |
