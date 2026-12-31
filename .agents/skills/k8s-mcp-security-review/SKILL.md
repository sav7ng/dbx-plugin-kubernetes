---
name: k8s-mcp-security-review
description: Audit manifest permissions, Kubeconfig/mTLS handling, same-origin redirects, redaction, path guards, and MCP 28-tool parity.
---

# Kubernetes MCP & Security Review

1. Read `.agents/rules/k8s-mcp-security.mdc`.
2. Verify `TestManifestMCPParityAndSchema` passes with 7 toolsets and 38 tools matching `manifest.json`.
3. Verify zero hardcoded real IPs, tokens, kubeconfigs, or PEM keys in code/tests/docs.
4. Verify `list_secrets` returns metadata/keys only and `get_resource_yaml` masks Secret `data`/`stringData` to `<REDACTED>`.
5. Verify `CheckRedirect`, `EncodeSegment`, `RedactAndTruncate`, and SSH tunnel TLS `ServerName` preservation tests pass.
