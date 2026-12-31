# connection-and-auth Specification

## Purpose
定义 `dbx-plugin-kubernetes` 的连接配置默认值、Kubeconfig/Bearer Token/mTLS 认证、SSH 隧道 TLS SNI 透传、同源重定向安全、错误脱敏与路径段安全校验行为。

## Requirements

### Requirement: 多模式认证与默认 HTTPS 6443 配置
系统 MUST 通过 DBX `connection-provider` 支持 `kubeconfig`（默认）、`token` 与 `client_cert` 三种认证模式，默认使用 `scheme: "https"` 与 `port: 6443`，在中英文描述中明确提示明文 `http` 仅限可信内网使用，并将 `kubeconfig_content`、`bearer_token`、`client_cert_pem` 与 `client_key_pem` 严格托管于 DBX Secret Store。

#### Scenario: SSH 隧道保留原 API Server TLS SNI
- **WHEN** DBX lifecycle 传入 `runtime.host` 与 `runtime.port`
- **THEN** Sidecar MUST 通过自定义 `DialContext` 拨号隧道地址，同时保留原 API Server 主机名作为 `tls.Config.ServerName`，避免破坏 TLS 证书校验

#### Scenario: Kubeconfig 解析 YAML/JSON 与拒绝 exec 插件
- **WHEN** 用户提供标准 YAML 或 JSON 格式的 Kubeconfig 并触发 `parse-kubeconfig` 或连接测试
- **THEN** Sidecar MUST 正确提取目标 `context` 的 `server`、CA/客户端证书、Token 或 Basic 凭据；若命中 `user.exec` 或 `auth-provider`，MUST 返回清晰可操作的错误提示说明改用静态凭据或 Token

### Requirement: 同源重定向校验与先脱敏再截断
系统 MUST 强制限制 HTTP 重定向仅允许同源且最多 10 跳，并在所有错误、日志与 Pod 日志输出中先脱敏再截断。

#### Scenario: 跨源重定向被阻断且不泄露敏感头
- **WHEN** 服务端返回跨源 `3xx` 重定向响应
- **THEN** 客户端 `CheckRedirect` MUST 立即剥离 `Authorization`、`Cookie` 与 `Token` 请求头并拒绝跟随跳转

#### Scenario: 认证与网络错误脱敏截断
- **WHEN** 错误正文或日志包含 Bearer Token、Base64 Basic Auth、PEM 私钥块或 Kubeconfig 原文
- **THEN** 系统 MUST 通过 `RedactAndTruncate` 结合 `AllSecrets()` 先执行敏感值替换，再按长度上限截断

### Requirement: Kubernetes 路径段安全校验
系统 MUST 通过 `EncodeSegment` 对所有 Namespace、ResourceName 与 Container 名称执行路径校验与 URL 编码。

#### Scenario: 非法路径段被拒绝
- **WHEN** 输入包含空字符串、`.`、`..`、`/`、`\`、`%`、ASCII 控制字符或超过 253 字符的标识符
- **THEN** 系统 MUST 返回 `ErrInvalidParams` 并拒绝发起上游 API 请求

### Requirement: WebSocket 子协议握手与隧道 TLS 复用
系统 MUST 通过纯 Go RFC 6455 客户端支持 `v4.channel.k8s.io` 子协议握手，用于 Pod `exec` 与 Port-Forward。

#### Scenario: 复用 TLS SNI、掩码帧与非 101 脱敏错误
- **WHEN** 调用 `DialWebSocket` 连接 `kube-apiserver`（含 SSH 隧道模式）
- **THEN** 客户端 MUST 复用 CA/mTLS/`ServerName` 配置、校验 `Sec-WebSocket-Accept`、对全部客户端帧执行随机 4 字节掩码，并在非 `101` 响应时经 `RedactAndTruncate` 返回错误
