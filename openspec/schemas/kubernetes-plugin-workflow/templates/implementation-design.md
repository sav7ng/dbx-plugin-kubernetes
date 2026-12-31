# 实现设计

## 1. 整体架构与分层边界

## 2. Go Sidecar（`backend/`，零外部依赖）

- `internal/dbxsdk`：
- `internal/k8s`（Kubeconfig 解析、TLS/mTLS/SNI、同源 Redirect、路径校验、脱敏、YAML）：
- `internal/service`（聚合降级、工作负载、Pod 日志、网络/配置/存储、Release 编排原语）：
- `internal/mcp`（6 Toolsets · 28 Tools）：
- `internal/plugin`（JSON-RPC 分发与 `parse-kubeconfig`）：

## 3. 前端工作台（`ui-src/`）

- `bridge/dbx.ts` 与 `context/WorkbenchContext.tsx`
- `theme/theme.ts` 与 `index.css`
- 复用组件与 8 大业务页面

## 4. 关键数据流与失败降级策略
