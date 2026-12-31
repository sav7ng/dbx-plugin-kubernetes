# 实现设计（Sprint 2）

- `backend/internal/k8s/ws.go`：RFC 6455 WebSocket 客户端（101 `Sec-WebSocket-Accept` 校验、随机 4 字节掩码帧、Ping/Pong、分片重组、TLS SNI 保留、非 101 映射脱敏）。
- `backend/internal/service/exec.go`：PTY 交互会话池（上限 8，256KB 环形缓冲，游标去重，`k8s/exec/output` 推送）与 `ExecPodCommand`（上限 64KB，1–30s）。
- `backend/internal/service/portforward.go`：仅绑定 `127.0.0.1`（上限 10），支持按 Service 自动解析首个 Ready Pod，连接断开时 `Service.Close()` 全部回收。
- `backend/internal/service/extensions.go`：CRD/CR 只读查询（`EncodeSegment` 严格校验）与 Helm v3 Secret 双层 Base64 + `io.LimitReader(4MB)` gzip 解压与脱敏。
- `backend/internal/mcp` & `plugin`：扩展至 7 Toolsets / 33 Tools 与 13 个新 RPC 方法。
