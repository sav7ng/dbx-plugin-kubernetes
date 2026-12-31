# 任务清单

## 1. 元信息

| 字段 | 内容 |
|------|------|
| Change ID | `bootstrap-kubernetes-plugin-mvp` |
| 当前 Sprint | Sprint 1（MVP） |
| 关联计划 | `07-iteration-plan.md` |

## 2. 实施任务

- [x] 2.1 （R-08 / AC-08）初始化 Git 仓库拉取 `LICENSE`，创建 `.gitignore`、`dbx-plugin.toml`、`.dbx-store.json`。
- [x] 2.2 （R-01 / AC-01）创建 `openspec/config.yaml`、`kubernetes-plugin-workflow` schema 与 12 个模板、5 个基线规格、5 个 `.agents/rules/`、4 个 `.agents/skills/` 及本 change 的 00–08 文档。
- [x] 2.3 （R-08 / AC-08）创建 `assets/plugin.svg`、`assets/connection.svg` 与严格合规的 `manifest.json`。
- [x] 2.4 （R-02, R-03 / AC-02, AC-03）实现 `backend/` 零依赖 Go Sidecar：`dbxsdk`、`k8s`（config/kubeconfig/client/errors/yaml/models + `k8s_test.go`）。
- [x] 2.5 （R-03, R-07 / AC-03, AC-07）实现 `backend/internal/service`（dashboard/cluster/workloads/pods/network/configs/resource/release + `service_test.go`）。
- [x] 2.6 （R-06, R-07 / AC-06, AC-07）实现 `backend/internal/mcp`（6 toolsets / 28 tools + `mcp_test.go`）与 `backend/internal/plugin`（handler/detect + `plugin_test.go`）。
- [x] 2.7 （R-04, R-05 / AC-04, AC-05）实现 `ui-src/` 基础工程、`bridge`、`theme`、`i18n`、`types`、`utils` 与全部单元测试。
- [x] 2.8 （R-04, R-05 / AC-04, AC-05）实现复用组件（`AdminLayout`、`ClusterCharts`、`PodLogDrawer`、`ResourceYamlDrawer`、`WorkloadDetailDrawer` 等）与 8 大业务页面。
- [x] 2.9 （R-08 / AC-08）创建 `scripts/package-target.mjs`、`.github/workflows/ci.yml`、`.github/workflows/plugin-release.yml`、`README.md`，并同步父目录品牌登记文件。

## 3. 验证任务

- [x] 3.1 运行 `openspec schema validate kubernetes-plugin-workflow` 与 `openspec validate --specs --strict`。
- [x] 3.2 运行 `cd backend && go test -v -race ./... && go vet ./... && go build`（验证后无残留临时二进制）。
- [x] 3.3 运行 `pnpm --dir ui-src run typecheck && pnpm --dir ui-src run test && pnpm --dir ui-src run build` 并确认输出 `DBX_UI_BUILD_SUCCESS` 与 `./assets/` 相对路径。
- [x] 3.4 运行 `node scripts/package-target.mjs` 并检查 `.dbxp` 排除 `openspec/`、`.agents/`、`ui-src/` 与 `.git/`。
- [x] 3.5 运行 `node ../scripts/verify-logos.mjs` 并确认全部 `PASS`。
- [x] 3.6 编写 `09-verification-report.md` 与 `10-release-summary.md`（DBX 桌面端实机/MCP 手工验收待用户在桌面端执行）。

## 4. Definition of Done

- [x] 当前 Sprint 自动化任务全部完成
- [x] 验证任务有真实输出证据
- [x] specs 与实现一致
- [x] 无硬编码真实 IP/内网地址、凭据或敏感构建产物
