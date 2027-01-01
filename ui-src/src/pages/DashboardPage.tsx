import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Card, Col, Empty, Flex, Row, Segmented, Skeleton, Space, Spin, Tag, Typography } from 'antd';
import {
  AppstoreOutlined,
  ClusterOutlined,
  ContainerOutlined,
  DesktopOutlined,
  RightOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { invokeRPC } from '../bridge/dbx';
import { ClusterResourceSummary, NodeUtilizationBars, PodStatusDonut } from '../components/ClusterCharts';
import type { NodeLoadMetric } from '../components/ClusterCharts';
import { KpiCard } from '../components/KpiCard';
import { StatusTag } from '../components/StatusTag';
import { TermText } from '../components/TermTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { ClusterOverview } from '../types/k8s';
import {
  DASHBOARD_CACHE_KEY,
  isValidCacheEntry,
  readDashboardMemCache,
  writeDashboardMemCache,
} from '../utils/dashboardCache';
import { formatAge, formatBytes } from '../utils/format';
import { describeEventReason, describeNodeRole, formatTermLabel } from '../utils/k8sTerms';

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
  const [loading, setLoading] = useState(() => Boolean(connectionId && !readDashboardMemCache(connectionId, namespace)));
  const [error, setError] = useState('');
  const [nodeFilter, setNodeFilter] = useState<'all' | 'ready' | 'abnormal'>('all');
  const [loadMetric, setLoadMetric] = useState<NodeLoadMetric>('cpu');
  const seqRef = useRef(0);

  useEffect(() => {
    if (!connectionId) return;
    const mem = readDashboardMemCache(connectionId, namespace);
    if (mem) {
      setOverview(mem.overview);
      setCachedAt(mem.updatedAt);
      return;
    }
    setOverview(null);
    setCachedAt(null);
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
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    try {
      const data = await invokeRPC<ClusterOverview>('k8s/dashboard/overview', { connectionId, namespace });
      if (seq !== seqRef.current) return;
      const now = Date.now();
      setOverview(data);
      setCachedAt(now);
      writeDashboardMemCache(connectionId, namespace, { overview: data, updatedAt: now });
      void remember(`${DASHBOARD_CACHE_KEY}:${namespace || '_all'}`, { overview: data, updatedAt: now });
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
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
          {loading && overview && (
            <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11 }}>
              <Space size={6}>
                <Spin size="small" />
                <span>{isEn ? 'Refreshing...' : '刷新中...'}</span>
              </Space>
            </Typography.Text>
          )}
          {!loading && cachedAt && (
            <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11 }}>
              {isEn ? `Cached ${dayjs(cachedAt).format('HH:mm:ss')}` : `缓存于 ${dayjs(cachedAt).format('HH:mm:ss')}`}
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
        <Flex vertical gap={SPACE.sm}>
          <Row gutter={[SPACE.sm, SPACE.sm]}>
            {[0, 1, 2, 3].map((i) => (
              <Col xs={24} sm={12} lg={6} key={i}>
                <Card><Skeleton active paragraph={{ rows: 2 }} /></Card>
              </Col>
            ))}
          </Row>
          <Row gutter={[SPACE.sm, SPACE.sm]}>
            <Col xs={24} lg={12}>
              <Card><Skeleton active paragraph={{ rows: 4 }} /></Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card><Skeleton active paragraph={{ rows: 4 }} /></Card>
            </Col>
          </Row>
          <Card><Skeleton active paragraph={{ rows: 4 }} /></Card>
        </Flex>
      ) : overview ? (
        <>
          <Row gutter={[SPACE.sm, SPACE.sm]}>
            <Col xs={24} sm={12} lg={6}>
              <KpiCard
                label={isEn ? 'Ready Nodes' : '就绪节点'}
                value={overview.nodeCounts.ready}
                suffix={`/ ${overview.nodeCounts.total}`}
                hint={
                  overview.nodeCounts.unschedulable > 0
                    ? (isEn ? `${overview.nodeCounts.unschedulable} cordoned` : `${overview.nodeCounts.unschedulable} 个已隔离（禁调度）`)
                    : (isEn ? `${overview.namespaceCount} namespaces` : `${overview.namespaceCount} 个命名空间`)
                }
                icon={<ClusterOutlined />}
                accent="#0891b2"
                onClick={() => navigate('/cluster')}
              />
            </Col>
            <Col xs={24} sm={12} lg={6}>
              <KpiCard
                label={isEn ? 'Healthy Deployments' : '健康部署 (Deployments)'}
                value={overview.workloadCounts.deploymentsReady}
                suffix={`/ ${overview.workloadCounts.deployments}`}
                hint={
                  isEn
                    ? `STS ${overview.workloadCounts.statefulSets} · DS ${overview.workloadCounts.daemonSets}`
                    : `有状态集 ${overview.workloadCounts.statefulSets} · 守护集 ${overview.workloadCounts.daemonSets}`
                }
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
            <Col xs={24} lg={12}>
              <Card
                className="k8s-overview-card"
                title={isEn ? 'Pod Status Distribution' : 'Pod 状态分布'}
                extra={
                  <Space size={8}>
                    {overview.podCounts.total > 0 && (
                      <Tag
                        color={overview.podCounts.abnormal > 0 ? 'warning' : 'success'}
                        className="tabular-nums"
                        style={{ margin: 0 }}
                      >
                        {overview.podCounts.abnormal > 0
                          ? (isEn ? `${overview.podCounts.abnormal} abnormal` : `${overview.podCounts.abnormal} 异常`)
                          : (isEn
                              ? `${Math.round((overview.podCounts.running / overview.podCounts.total) * 100)}% Running`
                              : `运行率 ${Math.round((overview.podCounts.running / overview.podCounts.total) * 100)}%`)}
                      </Tag>
                    )}
                    <Button
                      type="text"
                      size="small"
                      onClick={() => navigate('/pods')}
                      style={{ paddingInline: 6, fontSize: 12, color: 'var(--k8s-text-secondary)' }}
                    >
                      {isEn ? 'Pods' : '全部'}
                      <RightOutlined style={{ fontSize: 10 }} />
                    </Button>
                  </Space>
                }
              >
                <PodStatusDonut overview={overview} isEn={isEn} />
              </Card>
            </Col>
            <Col xs={24} lg={12}>
              <Card
                className="k8s-overview-card"
                title={isEn ? 'Cluster Resource Summary' : '集群资源水位'}
                extra={
                  <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                    {isEn ? `${overview.nodes.length} nodes` : `${overview.nodes.length} 个节点`}
                  </Typography.Text>
                }
              >
                <ClusterResourceSummary overview={overview} isEn={isEn} onSelectNode={openNodeDetail} />
              </Card>
            </Col>
          </Row>

          <Card
            title={isEn ? 'Node Resource Load' : '节点资源负载'}
            extra={
              overview.metricsAvailable ? (
                <Segmented
                  size="small"
                  value={loadMetric}
                  onChange={(v) => setLoadMetric(v as NodeLoadMetric)}
                  options={[
                    { value: 'cpu', label: 'CPU' },
                    { value: 'memory', label: isEn ? 'Memory' : '内存' },
                    { value: 'pods', label: 'Pods' },
                  ]}
                />
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {isEn ? 'Sorted by Pod density' : '按 Pod 密度降序'}
                </Typography.Text>
              )
            }
          >
            <NodeUtilizationBars
              nodes={overview.nodes}
              metricsAvailable={overview.metricsAvailable}
              metric={loadMetric}
              isEn={isEn}
              onSelect={openNodeDetail}
            />
          </Card>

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
                        <span>{`MEM ${n.memAllocBytes > 0 ? formatBytes(n.memAllocBytes) : (n.memCapacity || '-')}`}</span>
                        <span>{`Pods ${n.podCount}/${n.podAllocatable || '-'}`}</span>
                      </div>
                      <div className="k8s-node-tile-labels">
                        {`${(n.roles || ['worker']).map((role) => formatTermLabel(describeNodeRole(role), isEn)).join(', ')} · ${n.kubeletVersion || '-'}${n.unschedulable ? (isEn ? ' · Cordoned' : ' · 已隔离') : ''}`}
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
                        <Typography.Text strong style={{ fontSize: 12.5 }}>
                          <TermText term={describeEventReason(ev.reason)} isEn={isEn} showRawInZh />
                        </Typography.Text>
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
