# 需求复杂度评估（Sprint 2）

## 1. Change 元信息

| 字段 | 内容 |
|------|------|
| Change ID | `sprint2-advanced-ops` |
| 需求标题 | Sprint 2 高级运维增强：Pod 交互终端、本机回环 Port-Forward 与 CRD/Helm v3 只读视图 |
| 起草日期 | 2026-12-31 |
| 评估人 | sav7ng / AI 协作 |

## 2. 需求概览

在 v0.1.0 基础上，保持 `backend/go.mod` 零外部 Go 依赖，落地交互式 Pod `exec` 终端（纯 Go RFC 6455 WebSocket `v4.channel.k8s.io` + `@xterm/xterm`）、仅绑定 `127.0.0.1` 的本机 Port-Forward 与 CRD / Helm v3 只读视图，并扩展 5 个 MCP 工具（7 Toolsets / 33 Tools），随首版 `0.1.0` 一并发布。

## 3. 前置门禁结论

- 结论：允许继续
- Review Mode：`full`
- PLS Score：P(4) + 2×L(4) + 3×S(4) + R(4) = **28**（C4）
