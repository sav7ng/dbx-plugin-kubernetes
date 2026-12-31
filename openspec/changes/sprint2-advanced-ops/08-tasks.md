# 任务清单（Sprint 2）

## 实施任务

- [x] 2.1 （R-13 / AC-13）更新 `manifest.json`、`.dbx-store.json`、`backend/main.go`、`ui-src/package.json`、`openspec/` 与 `.agents/`。
- [x] 2.2 （R-09 / AC-09）实现 `backend/internal/k8s/ws.go` 与 `ws_test.go`。
- [x] 2.3 （R-10, R-11, R-12 / AC-10~12）实现 `backend/internal/service/{exec,portforward,extensions}.go` 与 `sprint2_test.go`，并在 `service.go` 提供 `Close()`。
- [x] 2.4 （R-13 / AC-13）更新 `backend/internal/mcp/{tools,handler,mcp_test}.go`（7 Toolsets / 33 Tools）与 `backend/internal/plugin/handler.go`。
- [x] 2.5 （R-10, R-11, R-12）更新 `ui-src/src/{types/k8s,i18n/messages,context/WorkbenchContext,App}.*`，新增 `PodExecDrawer.tsx`、`PortForwardModal.tsx`、`ExtensionsPage.tsx`，并集成至 `AdminLayout`、`PodsPage`、`PodDetailDrawer`、`WorkloadDetailDrawer`、`NetworkPage`、`ConnectionMcpPage`、`ResourceYamlDrawer`。
- [x] 2.6 更新 `README.md` 与 `../brand/logo-preview.html`。

## 验证任务

- [x] 3.1 `openspec schema validate kubernetes-plugin-workflow && openspec validate --specs --strict`
- [x] 3.2 `cd backend && go test -v -race ./... && go vet ./... && go build`
- [x] 3.3 `pnpm --dir ui-src install && pnpm --dir ui-src run typecheck && pnpm --dir ui-src run test && pnpm --dir ui-src run build`
- [x] 3.4 `node scripts/package-target.mjs` 并检查 `0.1.0` `.dbxp` 产物洁净度
- [x] 3.5 `node ../scripts/verify-logos.mjs`
- [x] 3.6 编写 `09-verification-report.md` 与 `10-release-summary.md`
