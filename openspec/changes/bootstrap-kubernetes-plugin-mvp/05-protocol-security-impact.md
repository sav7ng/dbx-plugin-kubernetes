# 协议与安全影响评估

## 1. `manifest.json` 最小权限与默认连接参数

- 仅申请 5 项最小权限：`host.workbench`、`host.events`、`host.storage`、`host.ai`、`host.openUrl:https://github.com`。
- 默认 `auth_mode: "kubeconfig"`、`scheme: "https"`、`port: 6443`，中英文描述明示 `http` 仅限可信内网使用。

## 2. 凭据隔离、mTLS 与 SSH 隧道 TLS SNI

- `kubeconfig_content`、`bearer_token`、`client_cert_pem`、`client_key_pem` 均声明为 `binding: "secret"`，由 DBX Secret Store 托管。
- 隧道拨号（`runtime.host`/`runtime.port`）保留原 `ServerURL` 主机名作为 TLS `ServerName`，无需开启 `skip_tls_verify`。

## 3. 同源重定向、路径穿越与先脱敏再截断

- `CheckRedirect` 强制同源且最多 10 跳，跨源时剥离 `Authorization`、`Cookie`、`Token` 并拒绝跟随。
- `EncodeSegment` 拦截空串、`.`、`..`、`/`、`\`、`%`、控制字符及 >253 字符路径段。
- `RedactAndTruncate` 始终先替换敏感值（含 `AllSecrets()`、Bearer Token、PEM 私钥块）再截断长度。

## 4. Secret 零外泄与 MCP 权限分级（`read`/`write`/`full`）

- 6 Toolsets / 28 Tools：`read` 工具设置 `readOnlyHint: true`；`full` 工具（`delete_workload`、`delete_pod`）设置 `destructiveHint: true` 且禁止 `readOnlyHint: true`。
- 工具 `inputSchema` 不含 `connectionId` 或任何凭据字段。
- `list_secrets` 仅返回元数据与 Key 名称；`get_resource_yaml` 对 `Secret` 强制将 `data` / `stringData` 替换为 `<REDACTED>`。

## 5. 前端沙箱与 XSS 防护（`SafeHtml` / `openExternalUrl`）

- 使用 `MemoryRouter`、禁止原生弹窗、禁止外部 CDN。
- 外部 HTML 经过 `dompurify` 3.5.2 + `DOMParser` 二次清洗；外链通过 `openExternalUrl`（`http:`/`https:` 白名单）打开或降级复制。

## 6. 残余风险与缓解措施

- 若用户主动勾选 `skip_tls_verify`，存在中间人风险（默认 `false`，表单明确提示仅用于自签名证书）。
- `kubeconfig` 中包含 `exec` 认证插件时首版不支持执行外部进程，避免任意命令执行风险，改为明确报错引导使用静态凭据或 Token。
