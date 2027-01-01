import React, { useMemo } from 'react';
import { Empty, Typography } from 'antd';
import type { ClusterOverview, NodeSummary } from '../types/k8s';
import { formatBytes, formatCPU } from '../utils/format';

export type NodeLoadMetric = 'cpu' | 'memory' | 'pods';

function clampPct(used: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used / total) * 100)));
}

function utilizationColor(pct: number, notReady?: boolean): string {
  if (notReady) return '#ef4444';
  if (pct >= 90) return '#ef4444';
  if (pct >= 75) return '#f59e0b';
  return '#0891b2';
}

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
    return (
      <div className="k8s-chart-empty">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No pods' : '暂无 Pod'} />
      </div>
    );
  }

  const r = 52;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="k8s-pod-dist">
      <div className="k8s-pod-donut-wrap">
        <svg width="144" height="144" viewBox="0 0 144 144" role="img" aria-label="Pod status distribution">
          <circle cx="72" cy="72" r={r} fill="none" stroke="var(--k8s-bg-muted)" strokeWidth="14" />
          {segments
            .filter((s) => s.value > 0)
            .map((s) => {
              const len = (s.value / total) * c;
              const el = (
                <circle
                  key={s.key}
                  cx="72"
                  cy="72"
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="14"
                  strokeDasharray={`${len} ${c - len}`}
                  strokeDashoffset={-offset}
                  transform="rotate(-90 72 72)"
                />
              );
              offset += len;
              return el;
            })}
          <text
            x="72"
            y="69"
            textAnchor="middle"
            fontSize="24"
            fontWeight="700"
            className="tabular-nums"
            fill="var(--k8s-text-primary)"
          >
            {total}
          </text>
          <text x="72" y="88" textAnchor="middle" fontSize="11.5" fill="var(--k8s-text-tertiary)">
            Pods
          </text>
        </svg>
      </div>
      <div className="k8s-pod-legend">
        {segments.map((s) => {
          const pct = clampPct(s.value, total);
          return (
            <div key={s.key} className="k8s-pod-legend-item">
              <div className="k8s-pod-legend-head">
                <span className="k8s-pod-legend-label">
                  <span className="k8s-pod-legend-dot" style={{ background: s.color }} />
                  <Typography.Text style={{ fontSize: 12.5 }}>{s.label}</Typography.Text>
                </span>
                <span className="k8s-pod-legend-nums tabular-nums">
                  <Typography.Text strong style={{ fontSize: 12.5 }}>
                    {s.value}
                  </Typography.Text>
                  <Typography.Text type="secondary" className="k8s-pod-legend-pct">
                    {`${pct}%`}
                  </Typography.Text>
                </span>
              </div>
              <div className="k8s-pod-legend-track">
                <div className="k8s-pod-legend-fill" style={{ width: `${pct}%`, background: s.color }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const ClusterResourceSummary: React.FC<{
  overview: ClusterOverview;
  isEn: boolean;
  onSelectNode: (name: string) => void;
}> = ({ overview, isEn, onSelectNode }) => {
  const stats = useMemo(() => {
    const nodes = overview.nodes || [];
    let cpuUsed = 0;
    let cpuAlloc = 0;
    let memUsed = 0;
    let memAlloc = 0;
    let podCap = 0;
    let peakNode: { name: string; pct: number; kind: 'cpu' | 'pods' } | null = null;

    for (const n of nodes) {
      cpuUsed += n.cpuUsageMilli || 0;
      cpuAlloc += n.cpuAllocMilli || 0;
      memUsed += n.memUsageBytes || 0;
      memAlloc += n.memAllocBytes || 0;
      podCap += n.podAllocatable || 0;

      const pct = overview.metricsAvailable
        ? clampPct(n.cpuUsageMilli || 0, n.cpuAllocMilli || 0)
        : clampPct(n.podCount, n.podAllocatable || 0);
      if (!peakNode || pct > peakNode.pct) {
        peakNode = { name: n.name, pct, kind: overview.metricsAvailable ? 'cpu' : 'pods' };
      }
    }

    return {
      cpuUsed,
      cpuAlloc,
      cpuPct: clampPct(cpuUsed, cpuAlloc),
      memUsed,
      memAlloc,
      memPct: clampPct(memUsed, memAlloc),
      podUsed: overview.podCounts.total,
      podCap,
      podPct: clampPct(overview.podCounts.total, podCap),
      peakNode,
    };
  }, [overview]);

  if (!overview.nodes || overview.nodes.length === 0) {
    return (
      <div className="k8s-chart-empty">
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No nodes' : '暂无节点'} />
      </div>
    );
  }

  const metricsOK = overview.metricsAvailable;
  const rows = [
    {
      key: 'cpu',
      label: isEn ? 'CPU Usage' : 'CPU 使用率',
      detail: metricsOK
        ? `${formatCPU(stats.cpuUsed)} / ${formatCPU(stats.cpuAlloc)}`
        : `${isEn ? 'Allocatable' : '可分配'} ${formatCPU(stats.cpuAlloc)}`,
      pct: metricsOK ? stats.cpuPct : null,
      color: utilizationColor(stats.cpuPct),
    },
    {
      key: 'memory',
      label: isEn ? 'Memory Usage' : '内存使用率',
      detail: metricsOK
        ? `${formatBytes(stats.memUsed)} / ${formatBytes(stats.memAlloc)}`
        : `${isEn ? 'Allocatable' : '可分配'} ${formatBytes(stats.memAlloc)}`,
      pct: metricsOK ? stats.memPct : null,
      color: utilizationColor(stats.memPct),
    },
    {
      key: 'pods',
      label: overview.namespace
        ? (isEn ? `Pod Capacity (${overview.namespace})` : `Pod 容量占比 (${overview.namespace})`)
        : (isEn ? 'Pod Capacity' : 'Pod 调度容量'),
      detail: `${stats.podUsed} / ${stats.podCap || '-'}`,
      pct: stats.podPct,
      color: utilizationColor(stats.podPct),
    },
  ];

  return (
    <div className="k8s-res-summary">
      <div className="k8s-res-list">
        {rows.map((row) => (
          <div key={row.key} className="k8s-res-row">
            <div className="k8s-res-head">
              <Typography.Text style={{ fontSize: 12.5 }}>{row.label}</Typography.Text>
              <span className="k8s-res-vals tabular-nums">
                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                  {row.detail}
                </Typography.Text>
                <Typography.Text
                  strong
                  style={{
                    fontSize: 12.5,
                    minWidth: 36,
                    textAlign: 'right',
                    color: row.pct === null ? 'var(--k8s-text-tertiary)' : undefined,
                  }}
                >
                  {row.pct === null ? 'N/A' : `${row.pct}%`}
                </Typography.Text>
              </span>
            </div>
            <div className="k8s-res-track">
              <div
                className="k8s-res-fill"
                style={{
                  width: `${row.pct ?? 0}%`,
                  background: row.color,
                }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="k8s-res-foot">
        <span className="k8s-res-foot-chips tabular-nums">
          <span className="k8s-res-chip">
            <span className="k8s-res-chip-dot" style={{ background: '#10b981' }} />
            {`${isEn ? 'Ready' : '就绪'} ${overview.nodeCounts.ready}`}
          </span>
          {overview.nodeCounts.unschedulable > 0 && (
            <span className="k8s-res-chip">
              <span className="k8s-res-chip-dot" style={{ background: '#f59e0b' }} />
              {`${isEn ? 'Cordoned' : '维护'} ${overview.nodeCounts.unschedulable}`}
            </span>
          )}
          {overview.nodeCounts.notReady > 0 && (
            <span className="k8s-res-chip">
              <span className="k8s-res-chip-dot" style={{ background: '#ef4444' }} />
              {`${isEn ? 'NotReady' : '异常'} ${overview.nodeCounts.notReady}`}
            </span>
          )}
        </span>
        {stats.peakNode && (
          <button
            type="button"
            className="k8s-res-peak-btn tabular-nums"
            title={stats.peakNode.name}
            onClick={() => onSelectNode(stats.peakNode!.name)}
          >
            <span className="k8s-res-peak-label">
              {stats.peakNode.kind === 'cpu' ? (isEn ? 'Peak CPU:' : 'CPU 峰值:') : (isEn ? 'Peak Pods:' : 'Pod 峰值:')}
            </span>
            <span className="k8s-res-peak-name mono-text">{stats.peakNode.name}</span>
            <span className="k8s-res-peak-pct">{`${stats.peakNode.pct}%`}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const NodeUtilizationBars: React.FC<{
  nodes: NodeSummary[];
  metricsAvailable: boolean;
  metric?: NodeLoadMetric;
  isEn: boolean;
  onSelect: (name: string) => void;
}> = ({ nodes, metricsAvailable, metric = 'cpu', isEn, onSelect }) => {
  const activeMetric: NodeLoadMetric = metricsAvailable ? metric : 'pods';

  const items = useMemo(() => {
    return nodes
      .map((n) => {
        const cpuPct = clampPct(n.cpuUsageMilli || 0, n.cpuAllocMilli || 0);
        const memPct = clampPct(n.memUsageBytes || 0, n.memAllocBytes || 0);
        const podPct = clampPct(n.podCount, n.podAllocatable || 0);
        const pct = activeMetric === 'memory' ? memPct : activeMetric === 'pods' ? podPct : cpuPct;
        return { node: n, cpuPct, memPct, podPct, pct };
      })
      .sort((a, b) => (b.pct !== a.pct ? b.pct - a.pct : a.node.name.localeCompare(b.node.name)));
  }, [nodes, activeMetric]);

  if (nodes.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No nodes' : '暂无节点'} />;
  }

  return (
    <div className="k8s-util-grid">
      {items.map(({ node: n, pct }) => {
        const notReady = n.status !== 'Ready';
        const barColor = utilizationColor(pct, notReady);
        const dotColor = notReady ? '#ef4444' : n.unschedulable ? '#f59e0b' : '#10b981';

        const metaText =
          activeMetric === 'memory'
            ? `MEM ${formatBytes(n.memUsageBytes)} / ${formatBytes(n.memAllocBytes)} · CPU ${formatCPU(n.cpuUsageMilli)}`
            : activeMetric === 'pods'
              ? `Pods ${n.podCount} / ${n.podAllocatable || '-'}${metricsAvailable ? ` · CPU ${formatCPU(n.cpuUsageMilli)}` : ` · CPU ${n.cpuCapacity || '-'}`}`
              : `CPU ${formatCPU(n.cpuUsageMilli)} / ${formatCPU(n.cpuAllocMilli)} · MEM ${formatBytes(n.memUsageBytes)}`;

        return (
          <button key={n.name} type="button" className="k8s-util-item" onClick={() => onSelect(n.name)}>
            <div className="k8s-util-row">
              <span className="k8s-util-title">
                <span className="k8s-util-dot" style={{ background: dotColor }} />
                <span className="k8s-util-name mono-text" title={n.name}>
                  {n.name}
                </span>
              </span>
              <span className="k8s-util-pct tabular-nums" style={{ color: pct >= 75 || notReady ? barColor : undefined }}>
                {`${pct}%`}
              </span>
            </div>
            <div className="k8s-util-track">
              <div className="k8s-util-fill" style={{ width: `${pct}%`, background: barColor }} />
            </div>
            <div className="k8s-util-meta tabular-nums">{metaText}</div>
          </button>
        );
      })}
    </div>
  );
};
