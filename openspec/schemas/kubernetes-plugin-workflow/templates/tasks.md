# 任务清单

> 至少必须做：任务可勾选、关联 R/AC、精确到文件/模块，并包含验证任务。

## 1. 元信息

| 字段 | 内容 |
|------|------|
| Change ID |  |
| 当前 Sprint |  |
| 关联计划 | `07-iteration-plan.md` |

## 2. 实施任务

- [ ] 2.1 （R- / AC-）新增/修改 `path/to/file`：具体动作。

## 3. 验证任务

- [ ] 3.1 运行 `openspec schema validate kubernetes-plugin-workflow` 与 `openspec validate --specs --strict`。
- [ ] 3.2 运行 `cd backend && go test -v -race ./... && go vet ./... && go build .`。
- [ ] 3.3 运行 `pnpm --dir ui-src run typecheck && pnpm --dir ui-src run test && pnpm --dir ui-src run build` 并确认输出 `DBX_UI_BUILD_SUCCESS`。
- [ ] 3.4 运行 `node scripts/package-target.mjs` 并检查 `.dbxp` 排除 `openspec/`、`.agents/`、`ui-src/` 与 `.dbx-dev/`。
- [ ] 3.5 运行 `node ../scripts/verify-logos.mjs` 并确认全部 `PASS`。
- [ ] 3.6 记录 DBX 桌面端实机/MCP 手工验收指引。

## 4. Definition of Done

- [ ] 当前 Sprint 任务全部完成
- [ ] 验证任务有真实输出证据
- [ ] specs 与实现一致
- [ ] 无硬编码真实 IP/内网地址、凭据或敏感构建产物
