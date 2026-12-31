# 需求摘要（Sprint 2）

- **R-09 / AC-09**：纯 Go RFC 6455 WebSocket 客户端（复用 CA/mTLS/SNI 与 SSH 隧道，支持掩码帧、Ping/Pong 与 `v4.channel.k8s.io` 子协议）。
- **R-10 / AC-10**：交互式 Pod `exec` 终端（`PodExecDrawer` + `@xterm/xterm` 双通道实时推流/游标轮询）与受限 MCP 工具 `exec_pod_command`（`full` 级，超时 1–30s，输出 64KB 脱敏截断）。
- **R-11 / AC-11**：本机 Port-Forward（严格仅绑定 `127.0.0.1`，断开连接自动回收，支持 K8s < 1.30 降级返回 `kubectl port-forward` 命令指引）。
- **R-12 / AC-12**：CRD 与动态 Custom Resource 只读浏览（`/extensions` + YAML 查看）及 Helm v3 Release 只读解包（上限 4MB 防 zip 炸弹，敏感 Values 递归脱敏，清单仅返回资源索引）。
- **R-13 / AC-13**：MCP 清单与 `manifest.json` 严格对齐 7 Toolsets / 33 Tools，版本号统一维持 `0.1.0`。
