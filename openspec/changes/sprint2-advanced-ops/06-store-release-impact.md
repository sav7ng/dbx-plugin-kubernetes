# DBX Store 发布影响评估（Sprint 2）

- 版本号统一保持：`manifest.json`、`.dbx-store.json`、`backend/main.go`、`ui-src/package.json`、`.github/workflows/plugin-release.yml` 均为 `0.1.0`。
- 新增前端依赖 `@xterm/xterm` 与 `@xterm/addon-fit`（打包入 `ui/assets/`，无外部 CDN）。
- `backend/go.mod` 维持零外部 Go 依赖。
