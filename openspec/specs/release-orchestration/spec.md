# release-orchestration Specification

## Purpose
定义面向未来 Release Manager 控制者插件的 Kubernetes 发版编排原语（集群健康与就绪门禁、镜像滚动更新等待与安全 YAML 查询）。

## Requirements

### Requirement: 发版前原子集群就绪度门禁
系统 MUST 提供 `check_cluster_readiness` 只读原语，在执行发版前核验 API 连通性、最小 Ready 节点数、目标命名空间以及目标工作负载健康态。

#### Scenario: 节点就绪不足或工作负载异常时阻断
- **WHEN** 集群 Ready 节点数低于 `minReadyNodes`，或目标工作负载存在缺失副本或 CrashLoopBackOff Pod
- **THEN** `check_cluster_readiness` MUST 返回 `ready: false` 并在 `blockers` 中列出具体阻塞原因

### Requirement: 更新镜像并同步等待滚动发布完成
系统 MUST 提供 `rollout_image_and_wait` 原语，更新 Deployment/StatefulSet 指定容器镜像并轮询 Rollout 终态。

#### Scenario: 滚动更新完成或超时诊断回传
- **WHEN** 调用 `rollout_image_and_wait` 更新镜像（最长等待 600s）
- **THEN** 系统 MUST 在 `observedGeneration >= generation` 且 `updatedReplicas == replicas && availableReplicas == replicas` 时返回成功；若超时或检测到 CrashLoopBackOff，MUST 自动附加异常 Pod 事件与经脱敏截断的日志尾
