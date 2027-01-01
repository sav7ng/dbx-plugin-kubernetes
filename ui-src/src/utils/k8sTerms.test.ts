import { describe, expect, it } from 'vitest';
import {
  describeAccessMode,
  describeBindingMode,
  describeCRDScope,
  describeEventReason,
  describeNodeCondition,
  describeNodeRole,
  describePodCondition,
  describePullPolicy,
  describeQoS,
  describeReclaimPolicy,
  describeSecretType,
  describeServiceType,
  describeStatus,
  describeTaintEffect,
  formatTermLabel,
  formatTermTooltip,
  isNodeConditionHealthy,
} from './k8sTerms';

describe('k8sTerms dictionary', () => {
  it('translates common pod, workload, and helm statuses with raw enum tooltips', () => {
    const crash = describeStatus('CrashLoopBackOff');
    expect(formatTermLabel(crash, false)).toBe('反复崩溃');
    expect(formatTermLabel(crash, true)).toBe('CrashLoopBackOff');
    expect(formatTermTooltip(crash, false)).toContain('CrashLoopBackOff');
    expect(crash.color).toBe('error');

    const helm = describeStatus('deployed');
    expect(formatTermLabel(helm, false)).toBe('已部署');
    expect(helm.color).toBe('success');

    const cordoned = describeStatus('Cordoned');
    expect(formatTermLabel(cordoned, false)).toBe('已隔离');
    expect(cordoned.color).toBe('warning');
  });

  it('handles dynamic Init container status prefixes gracefully', () => {
    const initProgress = describeStatus('Init:1/2');
    expect(formatTermLabel(initProgress, false)).toBe('初始化 1/2');
    expect(initProgress.color).toBe('processing');

    const initCrash = describeStatus('Init:CrashLoopBackOff');
    expect(formatTermLabel(initCrash, false)).toBe('初始化·反复崩溃');
    expect(initCrash.color).toBe('error');
  });

  it('falls back cleanly for unknown raw values', () => {
    const custom = describeStatus('CustomPhase');
    expect(formatTermLabel(custom, false)).toBe('CustomPhase');
    expect(formatTermTooltip(custom, false)).toBe('');
  });

  it('describes storage, network, config, and node enums accurately', () => {
    expect(describeAccessMode('ReadWriteOnce').zh).toContain('RWO');
    expect(describeBindingMode('WaitForFirstConsumer').zh).toBe('延迟绑定');
    expect(describeReclaimPolicy('Retain').zh).toBe('保留数据');
    expect(describeServiceType('ClusterIP').zh).toBe('集群内网');
    expect(describeSecretType('kubernetes.io/dockerconfigjson').zh).toBe('镜像仓库凭证');
    expect(describeQoS('Guaranteed').zh).toContain('Guaranteed');
    expect(describePullPolicy('IfNotPresent').zh).toBe('本地缺失时拉取');
    expect(describeTaintEffect('NoExecute').zh).toBe('禁止并驱逐');
    expect(describeCRDScope('Namespaced').zh).toBe('命名空间级');
    expect(describeNodeRole('control-plane').zh).toBe('控制面');
    expect(describePodCondition('ContainersReady').zh).toBe('容器全部就绪');
    expect(describeEventReason('FailedScheduling').zh).toBe('调度失败');
  });

  it('evaluates node condition health polarity correctly', () => {
    expect(describeNodeCondition('MemoryPressure').zh).toBe('内存压力');
    expect(isNodeConditionHealthy('Ready', 'True')).toBe(true);
    expect(isNodeConditionHealthy('Ready', 'False')).toBe(false);
    expect(isNodeConditionHealthy('MemoryPressure', 'False')).toBe(true);
    expect(isNodeConditionHealthy('MemoryPressure', 'True')).toBe(false);
  });
});
