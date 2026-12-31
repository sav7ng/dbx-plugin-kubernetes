# 迭代计划

## 1. Sprint 划分与 PLS 聚合

| Sprint | 目标 | 范围 | 依赖 | 状态 |
|--------|------|------|------|------|
| Sprint 1 | 完成 `dbx-plugin-kubernetes` MVP 全量代码、OpenSpec 工作流、打包与自动化验证 | 00–08 文档、Go Sidecar、8 大前端模块、28 MCP 工具、CI/Release、Logo 登记同步 | Go 1.26、Node 22/pnpm 10、OpenSpec 2.4.2 | 进行中 |
| Sprint 2（规划） | 高级运维增强 | WebSocket/SPDY 交互式 Pod `exec` 终端、Port-Forward、CRD/Helm 只读视图 | Sprint 1 上架验收 | 待规划 |

## 2. 验收入口与风险缓解

- 自动化门禁：OpenSpec 校验 + Go `-race` 测试/vet/build + UI typecheck/test/build + `.dbxp` 打包洁净度 + 家族 Logo 校验。
- 实机风险：不同 Kubernetes 发行版（EKS/ACK/K3s/kubeadm）的 RBAC 与 Metrics Server 差异，通过 `partialErrors` 与自动降级缓解。
