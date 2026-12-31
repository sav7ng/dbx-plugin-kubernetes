# DBX Store 发布影响评估

## 1. 元数据与版本策略

| 文件 | 变更说明 |
|------|----------|
| `manifest.json` | 初始版本 `0.1.0`，声明 5 项最小权限、15 个连接字段、6 toolsets / 28 tools 与 `zh-CN` 本地化 |
| `.dbx-store.json` | 初始商店元数据、tags 与中英文描述 |
| `dbx-plugin.toml` | 配置 Go Sidecar `dbx-kubernetes` 与 `[package] include = ["assets", "ui", "LICENSE"]` |
| `backend/main.go` | `buildVersion = "0.1.0"` 与 `manifest.json` 对齐 |
| `ui-src/package.json` | `version: "0.1.0"` 与 `manifest.json` 对齐 |

## 2. 五平台 `.dbxp` 构建矩阵与产物洁净度

通过 `.github/workflows/plugin-release.yml` 复用 `t8y2/dbx` 可重用工作流构建 `linux-x64`、`linux-arm64`、`windows-x64`、`darwin-x64`、`darwin-arm64`。`scripts/package-target.mjs` 仅打包运行必需文件并生成 `checksums.json` 与 `.artifact.json`。

## 3. 品牌 Logo、README、License 与本地化

- 启用 `brand-logo-spec.md` 预留的极光青蓝色系（`#0891b2 → #0e7490`），创建 `assets/plugin.svg` 与 `assets/connection.svg`，并同步登记到父目录 `brand-logo-spec.md`、`verify-logos.mjs`、`logo-preview.html`。
- 仓库已从远端拉取 `Apache-2.0` `LICENSE`。
- 提供完整中文 `README.md` 并更新「sav7ng DBX 插件矩阵」。

## 4. DBX Store 候选 PR 流程影响

待本地与实机验证完成后，在 GitHub 发布 `v0.1.0` Release，再向 `t8y2/dbx-store` 提交上架 PR。
