import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Card, Col, Empty, Flex, Row, Segmented, Space, Spin, Tag, Typography } from 'antd';
import {
  AppstoreOutlined,
  ClusterOutlined,
  ContainerOutlined,
  DesktopOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { invokeRPC } from '../bridge/dbx';
import { NodeUtilizationBars, PodStatusDonut } from '../components/ClusterCharts';
import { KpiCard } from '../components/KpiCard';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { ClusterOverview } from '../types/k8s';
import {
  DASHBOARD_CACHE_KEY,
  isValidCacheEntry,
  readDashboardMemCache,
  writeDashboardMemCache,
} from '../utils/dashboardCache';
import { formatAge } from '../utils/format';

export const DashboardPage: React.FC = () => {
  const {
    connectionId,
    namespace,
    locale,
    refreshTick,
    status,
    openNodeDetail,
    remember,
    recall,
  } = useWorkbench();
  const isEn = locale === 'en';
  const navigate = useNavigate();

  const [overview, setOverview] = useState<ClusterOverview | null>(() => readDashboardMemCache(connectionId, namespace)?.overview ?? null);
  const [cachedAt, setCachedAt] = useState<number | null>(() => readDashboardMemCache(connectionId, namespace)?.updatedAt ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [nodeFilter, setNodeFilter] = useState<'all' | 'ready' | 'abnormal'>('all');

  useEffect(() => {
    if (!connectionId) return;
    const mem = readDashboardMemCache(connectionId, namespace);
    if (mem) {
      setOverview(mem.overview);
      setCachedAt(mem.updatedAt);
      return;
    }
    void recall(`${DASHBOARD_CACHE_KEY}:${namespace || '_all'}`).then((raw) => {
      if (isValidCacheEntry(raw)) {
        writeDashboardMemCache(connectionId, namespace, raw);
        setOverview(raw.overview);
        setCachedAt(raw.updatedAt);
      }
    });
  }, [connectionId, namespace, recall]);

  const fetchOverview = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      const data = await invokeRPC<ClusterOverview>('k8s/dashboard/overview', { connectionId, namespace });
      const now = Date.now();
      setOverview(data);
      setCachedAt(now);
      writeDashboardMemCache(connectionId, namespace, { overview: data, updatedAt: now });
      void remember(`${DASHBOARD_CACHE_KEY}:${namespace || '_all'}`, { overview: data, updatedAt: now });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, namespace, remember]);

  useEffect(() => {
    if (connectionId) void fetchOverview();
  }, [connectionId, namespace, refreshTick, fetchOverview]);

  const visibleNodes = (overview?.nodes || []).filter((n) => {
    if (nodeFilter === 'ready') return n.status === 'Ready' && !n.unschedulable;
    if (nodeFilter === 'abnormal') return n.status !== 'Ready' || n.unschedulable;
    return true;
  });

  return (
    <Flex vertical gap={SPACE.sm}>
      <div className="k8s-greeting-banner">
        <Flex justify="space-between" align="flex-end" wrap gap={12}>
          <div>
            <Space align="center" size={10} wrap>
              <h1 className="k8s-hero-title">{isEn ? 'Kubernetes Overview' : 'Kubernetes 集群概览'}</h1>
              {overview?.version?.gitVersion && <Tag color="cyan" className="tabular-nums">{overview.version.gitVersion}</Tag>}
              {namespace && <Tag color="blue">{`ns: ${namespace}`}</Tag>}
              {overview && !overview.metricsAvailable && (
                <Tag color="default">{isEn ? 'Metrics N/A (allocatable mode)' : '无 Metrics Server（分配率模式）'}</Tag>
              )}
            </Space>
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              {status?.serverUrl || (isEn ? 'Connected to Kubernetes API Server' : '已连接 Kubernetes API Server')}
            </Typography.Text>
          </div>
          {cachedAt && (
            <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11 }}>
              {loading
                ? (isEn ? 'Refreshing...' : '刷新中...')
                : (isEn ? `Cached ${dayjs(cachedAt).format('HH:mm:ss')}` : `缓存于 ${dayjs(cachedAt).format('HH:mm:ss')}`)}
            </Typography.Text>
          )}
        </Flex>
      </div>

      {error && <Alert type="error" showIcon message={error} />}
      {overview?.partialErrors && overview.partialErrors.length > 0 && (
        <Alert
          type="warning"
          showIcon
          message={isEn ? 'Some sections degraded (check RBAC permissions)' : '部分模块因 RBAC 权限受限已优雅降级'}
          description={overview.partialErrors.join(' · ')}
        />
      )}

      {!overview && loading ? (
        <div style={{ textAlign: 'center', padding: 64 }}><Spin /></div>
      ) : overview ? (
        <>
          <Row gutter={[SPACE.sm, SPACE.sm]}>
            <Col xs={24} sm={12} lg={6}>
              <KpiCard
                label={isEn ? 'Ready Nodes' : '就绪节点'}
                value={overview.nodeCounts.ready}
                suffix={`/ ${overview.nodeCounts.total}`}
                hint={overview.nodeCounts.unschedulable > 0 ? `${overview.nodeCounts.unschedulable} cordoned` : (isEn ? `${overview.namespaceCount} namespaces` : `${overview.namespaceCount} 个命名空间`)}
                icon={<ClusterOutlined />}
                accent="#0891b2"
                onClick={() => navigate('/cluster')}
              />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <KpiCard
                label={isEn ? 'Healthy Deployments' : '健康 Deployments'}
                value={overview.workloadCounts.deploymentsReady}
                suffix={`/ ${overview.workloadCounts.deployments}`}
                hint={`STS ${overview.workloadCounts.statefulSets} · DS ${overview.workloadCounts.daemonSets}`}
                icon={<AppstoreOutlined />}
                accent="#10b981"
                onClick={() => navigate('/workloads')}
              />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <KpiCard
                label={isEn ? 'Running Pods' : '运行中 Pods'}
                value={overview.podCounts.running}
                suffix={`/ ${overview.podCounts.total}`}
                hint={overview.podCounts.abnormal > 0 ? (isEn ? `${overview.podCounts.abnormal} abnormal` : `${overview.podCounts.abnormal} 个异常/等待`) : (isEn ? 'All healthy' : '全部正常')}
                icon={<ContainerOutlined />}
                accent="#2563eb"
                onClick={() => navigate('/pods')}
              />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <KpiCard
                label={isEn ? 'Warning Events' : '告警事件'}
                value={overview.warningCount}
                hint={isEn ? 'Click to inspect events' : '点击前往事件列表排查'}
                icon={<WarningOutlined />}
                accent={overview.warningCount > 0 ? '#f59e0b' : '#71717a'}
                onClick={() => navigate('/cluster?tab=events')}
              />
            </Col>
          </Row>

          <Row gutter={[SPACE.sm, SPACE.sm]}>
            <Col xs={24} lg={10}>
              <Card title={isEn ? 'Pod Status Distribution' : 'Pod 状态分布'} style={{ height: '100%' }}>
                <PodStatusDonut overview={overview} isEn={isEn} />
              </Card>
            </Col>
            <Col xs={24} lg={14}>
              <Card title={isEn ? 'Node Resource Allocation' : '节点资源负载'} style={{ height: '100%' }}>
                <NodeUtilizationBars
                  nodes={overview.nodes}
                  metricsAvailable={overview.metricsAvailable}
                  isEn={isEn}
                  onSelect={openNodeDetail}
                />
              </Card>
            </Col>
          </Row>

          <Card
            title={isEn ? 'Cluster Nodes' : '集群节点网格'}
            extra={
              <Segmented
                size="small"
                value={nodeFilter}
                onChange={(v) => setNodeFilter(v as 'all' | 'ready' | 'abnormal')}
                options={[
                  { value: 'all', label: `${isEn ? 'All' : '全部'} (${overview.nodes.length})` },
                  { value: 'ready', label: isEn ? 'Ready' : '就绪' },
                  { value: 'abnormal', label: isEn ? 'Issue' : '异常/维护' },
                ]}
              />
            }
          >
            {visibleNodes.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No matching nodes' : '暂无匹配节点'} />
            ) : (
              <div className="k8s-node-grid">
                {visibleNodes.map((n) => {
                  const tileClass =
                    n.status !== 'Ready'
                      ? 'k8s-node-tile k8s-node-tile--notready'
                      : n.unschedulable
                        ? 'k8s-node-tile k8s-node-tile--cordoned'
                        : 'k8s-node-tile k8s-node-tile--ready';
                  return (
                    <button key={n.name} type="button" className={tileClass} onClick={() => openNodeDetail(n.name)}>
                      <DesktopOutlined className="k8s-node-tile-icon" />
                      <div className="k8s-node-tile-title mono-text">{n.name}</div>
                      <div className="k8s-node-tile-metrics tabular-nums">
                        <span>{`CPU ${n.cpuCapacity || '-'}`}</span>
                        <span>{`MEM ${n.memCapacity || '-'}`}</span>
                        <span>{`Pods ${n.podCount}/${n.podAllocatable || '-'}`}</span>
                      </div>
                      <div className="k8s-node-tile-labels">
                        {`${(n.roles || ['worker']).join(', ')} · ${n.kubeletVersion || '-'}${n.unschedulable ? ' · Cordoned' : ''}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          <Card title={isEn ? 'Recent Warning Events' : '近期告警事件'}>
            {overview.recentEvents.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No warning events' : '暂无告警事件'} />
            ) : (
              <Flex vertical gap={8}>
                {overview.recentEvents.map((ev) => (
                  <Flex key={`${ev.namespace}/${ev.name}`} justify="space-between" align="flex-start" gap={12} style={{ borderBottom: '1px solid var(--k8s-border-subtle)', paddingBottom: 8 }}>
                    <Flex vertical gap={2} style={{ minWidth: 0 }}>
                      <Space size={6} wrap>
                        <StatusTag status={ev.type} />
                        <Typography.Text strong style={{ fontSize: 12.5 }}>{ev.reason}</Typography.Text>
                        <Typography.Text type="secondary" className="mono-text" style={{ fontSize: 12 }}>
                          {`${ev.objectKind}/${ev.objectName}`}
                        </Typography.Text>
                        {ev.namespace && <Tag style={{ margin: 0 }}>{ev.namespace}</Tag>}
                      </Space>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{ev.message}</Typography.Text>
                    </Flex>
                    <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11.5, flexShrink: 0 }}>
                      {`${ev.count}x · ${formatAge(ev.lastTimestamp)}`}
                    </Typography.Text>
                  </Flex>
                ))}
              </Flex>
            )}
          </Card>
        </>
      ) : null}
    </Flex>
  );
};
