# 候选方案评估与确认（Sprint 2）

- 状态：**已确认**（延续用户确定的零外部 Go 依赖原则）
- 选定方案：纯 Go 标准库实现 RFC 6455 WebSocket 客户端 + `compress/gzip` 解压 Helm v3 Secret；前端引入 `@xterm/xterm` + `@xterm/addon-fit` 渲染终端。
