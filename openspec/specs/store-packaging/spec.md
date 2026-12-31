# store-packaging Specification

## Purpose
定义 `dbx-plugin-kubernetes` 的确定性 `.dbxp` 打包、产物洁净度、五平台发布矩阵、家族品牌 Logo 一致性与 DBX Store 元数据规范。

## Requirements

### Requirement: 确定性插件包与洁净度约束
`scripts/package-target.mjs` 与 `dbx-plugin.toml` MUST 仅将运行必需文件（`manifest.json`、`bin/<target>/dbx-kubernetes[.exe]`、`assets/`、`ui/`、`LICENSE`、`checksums.json`）打入 `.dbxp` 归档。

#### Scenario: 排除开发与工作流目录
- **WHEN** 执行 `node scripts/package-target.mjs` 生成 `.dbxp` 与 `.artifact.json`
- **THEN** 压缩包内 SHALL NOT 包含 `openspec/`、`.agents/`、`ui-src/`、`.git/`、`.dbx-dev/` 或任何敏感文件

### Requirement: 版本号一致性与家族品牌规范
`manifest.json`、`backend/main.go`（`buildVersion`）、`ui-src/package.json` 与 `.dbx-store.json` 的版本号与 `Apache-2.0` 协议信息 MUST 保持一致，且 Logo 资产 MUST 通过全家族校验脚本。

#### Scenario: 构建产线验证相对资源路径与 Logo 规范
- **WHEN** 执行 `pnpm --dir ui-src run build` 与 `node ../scripts/verify-logos.mjs`
- **THEN** MUST 产出引用 `./assets/` 的 `ui/index.html`、打印 `DBX_UI_BUILD_SUCCESS`，且 `dbx-plugin-kubernetes` 全部 3 处 SVG 资产校验 `PASS`
