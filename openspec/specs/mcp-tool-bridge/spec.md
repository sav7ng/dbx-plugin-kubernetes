# mcp-tool-bridge Specification

## Purpose
定义 `dbx-plugin-kubernetes` 通过 DBX MCP Server 向内置 AI 与外部客户端暴露的 7 个 Toolsets 与 38 个工具契约、权限映射、Secret 零外泄与 Schema 安全约束。

## Requirements

### Requirement: Manifest 与 Go MCP 工具清单严格一致
`manifest.json` 声明的 MCP `toolsets`（7 个）、`tools`（38 个）与 `access` 级别（`read`/`write`/`full`）MUST 与 `backend/internal/mcp` 注册表保持 100% 一致。

#### Scenario: 最小权限注解映射
- **WHEN** Sidecar 返回 `mcp/tools` 工具清单
- **THEN** 所有 `read` 工具 MUST 设置 `readOnlyHint: true` 且不设置 `destructiveHint`；所有 `full` 工具（`delete_workload`、`delete_pod`、`exec_pod_command`、`drain_node`）MUST 设置 `destructiveHint: true` 且不设置 `readOnlyHint`

### Requirement: 便携 Schema 与 Secret 零外泄
MCP 工具入参 Schema MUST 仅使用可移植 JSON Schema 关键字且属性名匹配 `^[a-zA-Z0-9_]+$`，绝不得暴露连接或凭据字段，且 MCP 工具绝不得返回 Secret 明文值。

#### Scenario: 敏感字段不进入工具 Schema 且 Secret 值被屏蔽
- **WHEN** 检查全部 38 个 MCP 工具的 `inputSchema.properties`，或调用 `list_secrets`、`get_resource_yaml(kind="Secret")`、`get_helm_release`
- **THEN** Schema 中 SHALL NOT 包含 `connectionId`、`bearer_token`、`kubeconfig_content`、`client_key_pem`、`password`；`list_secrets` 仅返回元数据与 key 列表；`get_resource_yaml` MUST 将 `data`/`stringData` 值替换为 `<REDACTED>`；`get_helm_release` MUST 脱敏敏感 Values 键且仅返回资源元数据索引

### Requirement: 无状态会话池与错误脱敏
MCP 调用层 MUST 基于 `connectionId` 与配置指纹复用认证会话，并在返回任何错误文本前执行凭据脱敏。

#### Scenario: 敏感错误在 MCP 返回前脱敏
- **WHEN** 上游 Kubernetes API 返回包含敏感令牌或证书内容的错误
- **THEN** `mcp.Call` MUST 使用 `AllSecrets()` 执行 `Redact` 后再包装为 `isError: true` 的 `CallToolResult`
