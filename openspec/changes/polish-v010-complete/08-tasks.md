# 任务清单（v0.1.0 能力补齐）

## 实施任务

- [x] P.1 （R-14 / AC-14）实现 Pod `continue` 服务端分页与 `metrics.k8s.io` 实时 CPU/Mem 指标合并，以及 `PodDetailDrawer` Env/Probes/Requests/Limits/Mounts 展示。
- [x] P.2 （R-15 / AC-15）实现 CronJob 暂停/恢复、Workload 多 Pod 聚合日志、Node 安全驱逐（`policy/v1` Eviction 跳过 DaemonSet/镜像 Pod）与 Node 标签增删编辑。
- [x] P.3 （R-16 / AC-16）实现 ConfigMap 新建与 Key 增删；TLS Secret 基于 `crypto/x509` 解析 `tls.crt` 过期时间与预警（不读取/不暴露 `tls.key`）。
- [x] P.4 （R-17 / AC-17）新增零 CDN 的 `YamlCodeEditor`（行号 + Tab 2 空格缩进）与 `CreateResourceModal`（模板、多文档 `js-yaml.loadAll`、Dry-Run 预检、禁止通用创建 Secret）。
- [x] P.5 （R-18 / AC-18）实现 HPA、NetworkPolicy、ResourceQuota 与 RBAC 只读视图；同步 `manifest.json`、Go MCP、前端目录、`README.md`、`openspec/` 与 `.agents/` 至 7 Toolsets / 38 Tools（保持 `0.1.0`）。

## 验证任务

- [x] V.1 `openspec schema validate kubernetes-plugin-workflow && openspec validate --specs --strict`
- [x] V.2 `cd backend && go test -v -race ./... && go vet ./... && go build`
- [x] V.3 `pnpm --dir ui-src run typecheck && pnpm --dir ui-src run test && pnpm --dir ui-src run build`
- [x] V.4 `node scripts/package-target.mjs` 并检查 `0.1.0` `.dbxp` 产物洁净度
- [x] V.5 `node ../scripts/verify-logos.mjs`
- [x] V.6 编写 `09-verification-report.md` 与 `10-release-summary.md`
