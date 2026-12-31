import React from 'react';
import { Empty, Flex, Typography } from 'antd';
import type { ClusterOverview, NodeSummary } from '../types/k8s';
import { formatBytes, formatCPU } from '../utils/format';

export const PodStatusDonut: React.FC<{ overview: ClusterOverview; isEn: boolean }> = ({ overview, isEn }) => {
  const pc = overview.podCounts;
  const segments = [
    { key: 'running', label: isEn ? 'Running' : '运行中', value: pc.running, color: '#10b981' },
    { key: 'pending', label: isEn ? 'Pending' : '调度中', value: pc.pending, color: '#f59e0b' },
    { key: 'succeeded', label: isEn ? 'Succeeded' : '已完成', value: pc.succeeded, color: '#0891b2' },
    { key: 'failed', label: isEn ? 'Failed' : '失败', value: pc.failed, color: '#ef4444' },
  ];
  const total = Math.max(pc.total, segments.reduce((s, x) => s + x.value, 0));
  if (total === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No pods' : '暂无 Pod'} />;
  }

  const r = 48;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <Flex align="center" gap={24} wrap>
      <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label="Pod status distribution">
        <circle cx="66" cy="66" r={r} fill="none" stroke="var(--k8s-bg-muted)" strokeWidth="14" />
        {segments
          .filter((s) => s.value > 0)
          .map((s) => {
            const len = (s.value / total) * c;
            const el = (
              <circle
                key={s.key}
                cx="66"
                cy="66"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth="14"
                strokeDasharray={`${len} ${c - len}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 66 66)"
              />
            );
            offset += len;
            return el;
          })}
        <text x="66" y="63" textAnchor="middle" fontSize="22" fontWeight="600" fill="var(--k8s-text-primary)">
          {total}
        </text>
        <text x="66" y="81" textAnchor="middle" fontSize="11" fill="var(--k8s-text-tertiary)">
          Pods
        </text>
      </svg>
      <Flex vertical gap={8} style={{ flex: 1, minWidth: 140 }}>
        {segments.map((s) => (
          <Flex key={s.key} justify="space-between" align="center" gap={12}>
            <Flex align="center" gap={8}>
              <span style={{ width: 8, height: 8, borderRadius: 99, background: s.color, display: 'inline-block' }} />
              <Typography.Text style={{ fontSize: 12.5 }}>{s.label}</Typography.Text>
            </Flex>
            <Typography.Text strong className="tabular-nums" style={{ fontSize: 12.5 }}>
              {s.value}
            </Typography.Text>
          </Flex>
        ))}
      </Flex>
    </Flex>
  );
};

export const NodeUtilizationBars: React.FC<{
  nodes: NodeSummary[];
  metricsAvailable: boolean;
  isEn: boolean;
  onSelect: (name: string) => void;
}> = ({ nodes, metricsAvailable, isEn, onSelect }) => {
  if (nodes.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No nodes' : '暂无节点'} />;
  }
  return (
    <div className="k8s-util-grid">
      {nodes.map((n) => {
        const podPct = n.podAllocatable > 0 ? Math.min(100, Math.round((n.podCount / n.podAllocatable) * 100)) : 0;
        const cpuPct =
          metricsAvailable && n.cpuAllocMilli > 0
            ? Math.min(100, Math.round(((n.cpuUsageMilli || 0) / n.cpuAllocMilli) * 100))
            : podPct;
        const barColor =
          n.status !== 'Ready' ? '#ef4444' : cpuPct >= 85 ? '#f59e0b' : '#0891b2';
        const valText = metricsAvailable
          ? `CPU ${formatCPU(n.cpuUsageMilli)} / ${formatCPU(n.cpuAllocMilli)} · MEM ${formatBytes(n.memUsageBytes)}`
          : `Pods ${n.podCount} / ${n.podAllocatable || '-'} · ${cpuPct}%`;

        return (
          <button key={n.name} type="button" className="k8s-util-item" onClick={() => onSelect(n.name)}>
            <div className="k8s-util-row">
              <span className="k8s-util-name mono-text">{n.name}</span>
              <span className="k8s-util-val tabular-nums">{valText}</span>
            </div>
            <div className="k8s-util-track">
              <div className="k8s-util-fill" style={{ width: `${cpuPct}%`, background: barColor }} />
            </div>
          </button>
        );
      })}
    </div>
  );
};
