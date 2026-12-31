# 协议与安全影响评估（Sprint 2）

1. **Port-Forward 网络边界**：强制监听 `127.0.0.1:<localPort>`，绝不绑定 `0.0.0.0`，防止局域网未授权访问集群内服务。
2. **Pod `exec` 权限分级**：MCP `exec_pod_command` 归入 `full` 级并设置 `destructiveHint: true`；输出先经 `RedactAndTruncate` 脱敏再按 64KB 截断；超时钳制 1–30s。
3. **Helm v3 防 DoS 与零 Secret 外泄**：gzip 解压上限 4MB；列表不返回 Values/Manifest；详情递归脱敏敏感键；资源索引仅返回 `{ apiVersion, kind, namespace, name }`。
4. **WebSocket 安全**：复用 `tls.Config`（CA/mTLS/SNI）与同源连接目标，客户端发送帧强制 4 字节随机掩码，关闭连接时 `svc.Close()` 释放全部会话与端口监听。
