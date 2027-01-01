import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Popover,
  Segmented,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  AppstoreOutlined,
  BarsOutlined,
  CodeSandboxOutlined,
  EyeInvisibleOutlined,
  PushpinFilled,
  PushpinOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { invokeRPC, storageGet, storageSet } from '../bridge/dbx';
import { BatchUpdateHpaModal } from '../components/BatchUpdateHpaModal';
import { BatchUpdateImageModal } from '../components/BatchUpdateImageModal';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench, type WorkloadTarget } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { HPASummary, WorkloadSummary } from '../types/k8s';
import { formatAge, shortImage } from '../utils/format';
import { describeWorkloadKind, formatTermTooltip } from '../utils/k8sTerms';
import { compareAge, compareNumber, compareRatio, compareStringList, compareText } from '../utils/tableSort';
import { groupWorkloadsByLayer, type WorkloadSortMode } from '../utils/workloadLayers';

type WorkloadKind = WorkloadTarget['kind'] | 'HPA';

export const WorkloadsPage: React.FC = () => {
  const {
    connectionId,
    namespace,
    refreshTick,
    locale,
    openYaml,
    isPinned,
    togglePin,
  } = useWorkbench();
  const isEn = locale === 'en';
  const navigate = useNavigate();

  const [kind, setKind] = useState<WorkloadKind>('Deployment');
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [sortMode, setSortMode] = useState<WorkloadSortMode>('name-asc');
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(() => new Set());
  const [keyword, setKeyword] = useState('');
  const [pageSize, setPageSize] = useState<number>(20);

  useEffect(() => {
    void storageGet<'board' | 'table'>('global:workloads-view-mode').then((v) => {
      if (v === 'board' || v === 'table') setViewMode(v);
    });
    void storageGet<number>('global:workloads-page-size').then((v) => {
      if (v === 20 || v === 50 || v === 100 || v === 200 || v === 500) setPageSize(v);
    });
  }, []);

  const handleViewModeChange = (mode: 'board' | 'table') => {
    setViewMode(mode);
    void storageSet('global:workloads-view-mode', mode);
  };

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    void storageSet('global:workloads-page-size', nextSize);
  };

  const openDetailRoute = (target: { kind: string; namespace: string; name: string }) => {
    navigate(`/workloads/${target.kind}/${encodeURIComponent(target.namespace)}/${encodeURIComponent(target.name)}`);
  };
  const [items, setItems] = useState<WorkloadSummary[]>([]);
  const [hpas, setHpas] = useState<HPASummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [scaleTarget, setScaleTarget] = useState<WorkloadSummary | null>(null);
  const [scaleVal, setScaleVal] = useState(1);
  const [scaleBusy, setScaleBusy] = useState(false);
  const [imageTarget, setImageTarget] = useState<WorkloadSummary | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageForm] = Form.useForm();

  const [selectedWorkloadKeys, setSelectedWorkloadKeys] = useState<React.Key[]>([]);
  const [selectedHpaKeys, setSelectedHpaKeys] = useState<React.Key[]>([]);
  const [batchSelectMode, setBatchSelectMode] = useState(false);
  const [batchImageOpen, setBatchImageOpen] = useState(false);
  const [batchHpaTargets, setBatchHpaTargets] = useState<HPASummary[] | null>(null);

  const supportsBatchImage =
    kind === 'Deployment' || kind === 'StatefulSet' || kind === 'DaemonSet';

  useEffect(() => {
    setSelectedWorkloadKeys([]);
    setSelectedHpaKeys([]);
    setBatchSelectMode(false);
  }, [kind, namespace, connectionId]);

  const allWorkloadKeys = useMemo(
    () => items.map((it) => `${it.namespace}/${it.name}`),
    [items],
  );

  const allHpaKeys = useMemo(
    () => hpas.map((it) => `${it.namespace}/${it.name}`),
    [hpas],
  );

  const selectedWorkloads = useMemo(() => {
    const keySet = new Set(selectedWorkloadKeys);
    return items.filter((it) => keySet.has(`${it.namespace}/${it.name}`));
  }, [items, selectedWorkloadKeys]);

  const selectedHpas = useMemo(() => {
    const keySet = new Set(selectedHpaKeys);
    return hpas.filter((it) => keySet.has(`${it.namespace}/${it.name}`));
  }, [hpas, selectedHpaKeys]);

  const allWorkloadsSelected =
    allWorkloadKeys.length > 0 && selectedWorkloads.length === allWorkloadKeys.length;
  const allHpasSelected =
    allHpaKeys.length > 0 && selectedHpas.length === allHpaKeys.length;

  const toggleWorkloadKey = (key: string) => {
    setSelectedWorkloadKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleLayerSelection = (layerItems: WorkloadSummary[], selectAll: boolean) => {
    const layerKeys = layerItems.map((it) => `${it.namespace}/${it.name}`);
    setSelectedWorkloadKeys((prev) => {
      const next = new Set(prev);
      for (const k of layerKeys) {
        if (selectAll) next.add(k);
        else next.delete(k);
      }
      return Array.from(next);
    });
  };

  const tablePagination = useMemo(
    () => ({
      pageSize,
      showSizeChanger: true,
      pageSizeOptions: ['20', '50', '100', '200', '500'],
      showQuickJumper: true,
      showTotal: (total: number, range: [number, number]) =>
        isEn
          ? `${range[0]}-${range[1]} of ${total}`
          : `第 ${range[0]}-${range[1]} 条 / 共 ${total} 条`,
      onShowSizeChange: (_: number, size: number) => handlePageSizeChange(size),
      onChange: (_: number, size?: number) => {
        if (size && size !== pageSize) handlePageSizeChange(size);
      },
    }),
    [pageSize, isEn],
  );

  const hpaRowSelection = useMemo(
    () => ({
      selectedRowKeys: selectedHpaKeys,
      preserveSelectedRowKeys: true,
      onChange: (keys: React.Key[]) => setSelectedHpaKeys(keys),
      selections: [
        {
          key: 'select-all-pages',
          text: isEn
            ? `Select All (${allHpaKeys.length})`
            : `全选全部 (${allHpaKeys.length} 项)`,
          onSelect: () => setSelectedHpaKeys(allHpaKeys),
        },
        {
          key: 'invert-all',
          text: isEn ? 'Invert All' : '反选全部',
          onSelect: () => {
            const selectedSet = new Set(selectedHpaKeys);
            setSelectedHpaKeys(allHpaKeys.filter((k) => !selectedSet.has(k)));
          },
        },
        {
          key: 'clear-all',
          text: isEn ? 'Clear Selection' : '清空选择',
          onSelect: () => setSelectedHpaKeys([]),
        },
      ],
    }),
    [selectedHpaKeys, allHpaKeys, isEn],
  );

  const workloadRowSelection = useMemo(
    () => ({
      selectedRowKeys: selectedWorkloadKeys,
      preserveSelectedRowKeys: true,
      onChange: (keys: React.Key[]) => setSelectedWorkloadKeys(keys),
      selections: [
        {
          key: 'select-all-pages',
          text: isEn
            ? `Select All (${allWorkloadKeys.length})`
            : `全选全部 (${allWorkloadKeys.length} 项)`,
          onSelect: () => setSelectedWorkloadKeys(allWorkloadKeys),
        },
        {
          key: 'invert-all',
          text: isEn ? 'Invert All' : '反选全部',
          onSelect: () => {
            const selectedSet = new Set(selectedWorkloadKeys);
            setSelectedWorkloadKeys(allWorkloadKeys.filter((k) => !selectedSet.has(k)));
          },
        },
        {
          key: 'clear-all',
          text: isEn ? 'Clear Selection' : '清空选择',
          onSelect: () => setSelectedWorkloadKeys([]),
        },
      ],
    }),
    [selectedWorkloadKeys, allWorkloadKeys, isEn],
  );

  const layeredData = useMemo(
    () => groupWorkloadsByLayer(items, sortMode, hiddenLayers),
    [items, sortMode, hiddenLayers],
  );

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      if (kind === 'HPA') {
        const res = await invokeRPC<{ items: HPASummary[] }>('k8s/hpas/list', { connectionId, namespace, keyword });
        setHpas(res.items || []);
      } else {
        const res = await invokeRPC<{ items: WorkloadSummary[] }>('k8s/workloads/list', {
          connectionId,
          kind,
          namespace,
          keyword,
        });
        setItems(res.items || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, kind, namespace, keyword]);

  const handleSuspendCronJob = async (r: WorkloadSummary) => {
    try {
      await invokeRPC('k8s/workloads/suspendCronJob', {
        connectionId,
        namespace: r.namespace,
        name: r.name,
        suspend: !r.suspend,
      });
      message.success(r.suspend ? (isEn ? `Resumed ${r.name}` : `已恢复 CronJob：${r.name}`) : (isEn ? `Suspended ${r.name}` : `已暂停 CronJob：${r.name}`));
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load, refreshTick]);

  const handleRestart = async (r: WorkloadSummary) => {
    try {
      await invokeRPC('k8s/workloads/restart', { connectionId, kind: r.kind, namespace: r.namespace, name: r.name });
      message.success(isEn ? `Restart triggered for ${r.name}` : `已触发滚动重启：${r.name}`);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleScale = async () => {
    if (!scaleTarget) return;
    setScaleBusy(true);
    try {
      await invokeRPC('k8s/workloads/scale', {
        connectionId,
        kind: scaleTarget.kind,
        namespace: scaleTarget.namespace,
        name: scaleTarget.name,
        replicas: scaleVal,
      });
      message.success(isEn ? `Scaled ${scaleTarget.name} to ${scaleVal}` : `已将 ${scaleTarget.name} 扩缩容至 ${scaleVal}`);
      setScaleTarget(null);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setScaleBusy(false);
    }
  };

  const handleUpdateImage = async () => {
    if (!imageTarget) return;
    const vals = await imageForm.validateFields();
    setImageBusy(true);
    try {
      await invokeRPC('k8s/workloads/updateImage', {
        connectionId,
        kind: imageTarget.kind,
        namespace: imageTarget.namespace,
        name: imageTarget.name,
        container: vals.container || '',
        image: vals.image,
      });
      message.success(isEn ? 'Image update submitted' : '镜像更新已提交');
      setImageTarget(null);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImageBusy(false);
    }
  };

  const handleTriggerCronJob = async (r: WorkloadSummary) => {
    try {
      const res = await invokeRPC<{ jobName: string }>('k8s/workloads/triggerCronJob', {
        connectionId,
        namespace: r.namespace,
        name: r.name,
      });
      message.success(isEn ? `Created Job ${res.jobName}` : `已手动创建 Job：${res.jobName}`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Workloads' : '工作负载'}
        subtitle={isEn ? 'Scale, restart, update images, inspect revisions, and view YAML.' : '管理工作负载副本、滚动重启、镜像更新、版本回滚与 YAML。'}
      />
      {error && <Alert type="error" showIcon message={error} />}

      <Tabs
        className="k8s-view-tabs"
        activeKey={kind}
        onChange={(k) => setKind(k as WorkloadKind)}
        items={[
          { key: 'Deployment', label: <Tooltip title={formatTermTooltip(describeWorkloadKind('Deployment'), isEn)}>{isEn ? 'Deployments' : 'Deployments (无状态)'}</Tooltip> },
          { key: 'StatefulSet', label: <Tooltip title={formatTermTooltip(describeWorkloadKind('StatefulSet'), isEn)}>{isEn ? 'StatefulSets' : 'StatefulSets (有状态)'}</Tooltip> },
          { key: 'DaemonSet', label: <Tooltip title={formatTermTooltip(describeWorkloadKind('DaemonSet'), isEn)}>{isEn ? 'DaemonSets' : 'DaemonSets (守护集)'}</Tooltip> },
          { key: 'Job', label: <Tooltip title={formatTermTooltip(describeWorkloadKind('Job'), isEn)}>{isEn ? 'Jobs' : 'Jobs (任务)'}</Tooltip> },
          { key: 'CronJob', label: <Tooltip title={formatTermTooltip(describeWorkloadKind('CronJob'), isEn)}>{isEn ? 'CronJobs' : 'CronJobs (定时)'}</Tooltip> },
          { key: 'HPA', label: <Tooltip title={formatTermTooltip(describeWorkloadKind('HPA'), isEn)}>{isEn ? 'HPAs' : 'HPAs (自动伸缩)'}</Tooltip> },
        ]}
      />

      <div className="k8s-filter-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={isEn ? 'Filter by name...' : '按名称搜索...'}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 240 }}
        />
        {kind !== 'HPA' && (
          <>
            <Segmented
              size="small"
              value={viewMode}
              onChange={(v) => handleViewModeChange(v as 'board' | 'table')}
              options={[
                { value: 'board', icon: <AppstoreOutlined />, label: isEn ? 'Board' : '分层卡片' },
                { value: 'table', icon: <BarsOutlined />, label: isEn ? 'Table' : '表格' },
              ]}
            />
            {viewMode === 'board' && (
              <>
                <Select
                  size="small"
                  value={sortMode}
                  onChange={setSortMode}
                  style={{ width: 132 }}
                  options={[
                    { value: 'name-asc', label: isEn ? 'Name A-Z' : '按名称升序' },
                    { value: 'name-desc', label: isEn ? 'Name Z-A' : '按名称降序' },
                    { value: 'age-desc', label: isEn ? 'Oldest First' : '按时间倒序' },
                    { value: 'status', label: isEn ? 'By Status' : '按状态分组' },
                  ]}
                />
                {layeredData.allLayers.length > 1 && (
                  <Popover
                    trigger="click"
                    placement="bottomLeft"
                    title={isEn ? 'Layer Visibility' : '分层显示设置'}
                    content={
                      <Flex vertical gap={6} style={{ minWidth: 160 }}>
                        {layeredData.allLayers.map((layer) => (
                          <Checkbox
                            key={layer}
                            checked={!hiddenLayers.has(layer)}
                            onChange={(e) => {
                              setHiddenLayers((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.delete(layer);
                                else next.add(layer);
                                return next;
                              });
                            }}
                          >
                            {layer}
                          </Checkbox>
                        ))}
                      </Flex>
                    }
                  >
                    <Button size="small" icon={<EyeInvisibleOutlined />} danger={layeredData.hiddenCount > 0}>
                      {layeredData.hiddenCount > 0
                        ? (isEn ? `Hidden ${layeredData.hiddenCount} layers` : `隐藏了 ${layeredData.hiddenCount} 个分层`)
                        : (isEn ? 'Layers' : '自定义分层')}
                    </Button>
                  </Popover>
                )}
              </>
            )}
          </>
        )}
        {supportsBatchImage && (
          <Space size={8} style={{ marginLeft: 'auto' }} wrap>
            {viewMode === 'board' && (
              <Button
                size="small"
                onClick={() => {
                  setBatchSelectMode((prev) => {
                    if (prev) setSelectedWorkloadKeys([]);
                    return !prev;
                  });
                }}
              >
                {batchSelectMode
                  ? isEn
                    ? 'Exit Batch'
                    : '退出批量选择'
                  : isEn
                    ? 'Batch Select'
                    : '批量选择'}
              </Button>
            )}
            {(viewMode === 'table' || batchSelectMode) && (
              <>
                <Button
                  size="small"
                  disabled={allWorkloadKeys.length === 0}
                  onClick={() =>
                    setSelectedWorkloadKeys(allWorkloadsSelected ? [] : allWorkloadKeys)
                  }
                >
                  {allWorkloadsSelected
                    ? isEn
                      ? 'Deselect All'
                      : '取消全选'
                    : isEn
                      ? `Select All (${allWorkloadKeys.length})`
                      : `全选全部 (${allWorkloadKeys.length})`}
                </Button>
                <Button
                  size="small"
                  type="primary"
                  disabled={selectedWorkloads.length === 0}
                  onClick={() => setBatchImageOpen(true)}
                >
                  {isEn
                    ? `Batch Edit Image (${selectedWorkloads.length})`
                    : `批量修改镜像 (${selectedWorkloads.length})`}
                </Button>
              </>
            )}
          </Space>
        )}
        {kind === 'HPA' && (
          <Space size={8} style={{ marginLeft: 'auto' }} wrap>
            <Button
              size="small"
              disabled={allHpaKeys.length === 0}
              onClick={() => setSelectedHpaKeys(allHpasSelected ? [] : allHpaKeys)}
            >
              {allHpasSelected
                ? isEn
                  ? 'Deselect All'
                  : '取消全选'
                : isEn
                  ? `Select All (${allHpaKeys.length})`
                  : `全选全部 (${allHpaKeys.length})`}
            </Button>
            <Button
              size="small"
              type="primary"
              disabled={selectedHpas.length === 0}
              onClick={() => setBatchHpaTargets(selectedHpas)}
            >
              {isEn
                ? `Batch Edit HPA (${selectedHpas.length})`
                : `批量修改 HPA (${selectedHpas.length})`}
            </Button>
          </Space>
        )}
      </div>

      {((kind === 'HPA' && selectedHpas.length > 0) ||
        (supportsBatchImage &&
          (viewMode === 'table' || batchSelectMode) &&
          selectedWorkloads.length > 0)) && (
        <div className="k8s-batch-banner">
          <Space size={8} wrap>
            <span className="tabular-nums">
              {kind === 'HPA'
                ? isEn
                  ? `Selected ${selectedHpas.length} of ${allHpaKeys.length} item(s)`
                  : `已选中 ${selectedHpas.length} / 共 ${allHpaKeys.length} 项`
                : isEn
                  ? `Selected ${selectedWorkloads.length} of ${allWorkloadKeys.length} item(s)`
                  : `已选中 ${selectedWorkloads.length} / 共 ${allWorkloadKeys.length} 项`}
            </span>
            {kind === 'HPA'
              ? selectedHpas.length < allHpaKeys.length && (
                  <Button
                    size="small"
                    type="link"
                    style={{ padding: 0, height: 'auto' }}
                    onClick={() => setSelectedHpaKeys(allHpaKeys)}
                  >
                    {isEn
                      ? `Select all ${allHpaKeys.length}`
                      : `全选全部 ${allHpaKeys.length} 项`}
                  </Button>
                )
              : selectedWorkloads.length < allWorkloadKeys.length && (
                  <Button
                    size="small"
                    type="link"
                    style={{ padding: 0, height: 'auto' }}
                    onClick={() => setSelectedWorkloadKeys(allWorkloadKeys)}
                  >
                    {isEn
                      ? `Select all ${allWorkloadKeys.length}`
                      : `全选全部 ${allWorkloadKeys.length} 项`}
                  </Button>
                )}
          </Space>
          <Button
            size="small"
            type="link"
            style={{ padding: 0, height: 'auto' }}
            onClick={() =>
              kind === 'HPA' ? setSelectedHpaKeys([]) : setSelectedWorkloadKeys([])
            }
          >
            {isEn ? 'Clear selection' : '清空选择'}
          </Button>
        </div>
      )}

      {kind === 'HPA' ? (
        <Table<HPASummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={hpas}
          scroll={{ x: 960 }}
          pagination={tablePagination}
          rowSelection={hpaRowSelection}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 200,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string) => <span className="mono-text">{v}</span>,
            },
            {
              title: isEn ? 'Namespace' : '命名空间',
              dataIndex: 'namespace',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.namespace, b.namespace),
            },
            {
              title: isEn ? 'Target' : '目标工作负载',
              dataIndex: 'targetRef',
              width: 200,
              ellipsis: true,
              sorter: (a, b) => compareText(a.targetRef, b.targetRef),
              render: (v: string) => <Tag color="cyan">{v}</Tag>,
            },
            {
              title: isEn ? 'Min / Max' : '最小 / 最大副本',
              width: 120,
              sorter: (a, b) => compareNumber(a.maxReplicas, b.maxReplicas) || compareNumber(a.minReplicas, b.minReplicas),
              render: (_, r) => <span className="tabular-nums">{`${r.minReplicas} - ${r.maxReplicas}`}</span>,
            },
            {
              title: isEn ? 'Replicas' : '当前/期望',
              width: 110,
              sorter: (a, b) => compareRatio(a.currentReplicas, a.desiredReplicas, b.currentReplicas, b.desiredReplicas),
              render: (_, r) => <span className="tabular-nums">{`${r.currentReplicas} / ${r.desiredReplicas}`}</span>,
            },
            {
              title: isEn ? 'Metrics' : '扩缩指标',
              dataIndex: 'metricsSummary',
              width: 150,
              ellipsis: true,
              sorter: (a, b) => compareText(a.metricsSummary, b.metricsSummary),
            },
            {
              title: isEn ? 'Actions' : '操作',
              width: 130,
              render: (_, r) => (
                <Space size={4}>
                  <button
                    type="button"
                    className="k8s-action-btn k8s-action-btn--primary"
                    onClick={() => setBatchHpaTargets([r])}
                  >
                    {isEn ? 'Edit' : '编辑'}
                  </button>
                  <button
                    type="button"
                    className="k8s-action-btn"
                    onClick={() => openYaml({ kind: 'HorizontalPodAutoscaler', namespace: r.namespace, name: r.name })}
                  >
                    YAML
                  </button>
                </Space>
              ),
            },
          ]}
        />
      ) : viewMode === 'board' ? (
        <Spin spinning={loading} tip={isEn ? 'Loading workloads...' : '正在加载工作负载...'}>
          <div style={{ minHeight: 200 }}>
            {!loading && layeredData.visibleGroups.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No workloads found' : '暂无工作负载'} />
            ) : (
              <Flex vertical gap={16}>
                {layeredData.visibleGroups.map((group) => {
                  const layerKeys = group.items.map((it) => `${it.namespace}/${it.name}`);
                  const selectedSet = new Set(selectedWorkloadKeys);
                  const layerSelectedCount = layerKeys.filter((k) => selectedSet.has(k)).length;
                  const layerAllSelected =
                    layerKeys.length > 0 && layerSelectedCount === layerKeys.length;
                  const layerPartial =
                    layerSelectedCount > 0 && layerSelectedCount < layerKeys.length;

                  return (
                    <div key={group.layer} className="k8s-wl-layer-group">
                      <div className="k8s-wl-layer-title">
                        {supportsBatchImage && batchSelectMode && (
                          <Checkbox
                            checked={layerAllSelected}
                            indeterminate={layerPartial}
                            onChange={(e) => toggleLayerSelection(group.items, e.target.checked)}
                          />
                        )}
                        <span>{group.layer}</span>
                        <Tag className="tabular-nums" style={{ margin: 0 }}>{group.items.length}</Tag>
                      </div>
                      <div className="k8s-wl-board-grid">
                        {group.items.map((r) => {
                          const rowKey = `${r.namespace}/${r.name}`;
                          const isSelected = selectedSet.has(rowKey);
                          const isZero = r.kind !== 'CronJob' && r.desired === 0;
                          const isHealthy = r.status === 'Healthy' || r.status === 'Completed';
                          const cardClass = `k8s-wl-card ${
                            isZero ? 'k8s-wl-card--zero' : isHealthy ? 'k8s-wl-card--healthy' : 'k8s-wl-card--warn'
                          }${supportsBatchImage && batchSelectMode && isSelected ? ' k8s-wl-card--selected' : ''}`;

                          const cardBody = (
                            <>
                              {supportsBatchImage && batchSelectMode && (
                                <span className="k8s-wl-card-check" aria-hidden="true">
                                  <Checkbox checked={isSelected} tabIndex={-1} style={{ pointerEvents: 'none' }} />
                                </span>
                              )}
                              <div className="k8s-wl-card-name mono-text" title={r.name}>{r.name}</div>
                              <div className="k8s-wl-card-metrics tabular-nums">
                                {r.kind === 'CronJob' ? (
                                  <span className="mono-text">{r.schedule || '-'}</span>
                                ) : (
                                  <>
                                    <span>
                                      {isEn ? 'Current:' : '当前:'}{' '}
                                      <b className={r.ready >= r.desired && r.desired > 0 ? 'k8s-wl-num--ok' : isZero ? '' : 'k8s-wl-num--warn'}>
                                        {r.ready}
                                      </b>
                                    </span>
                                    <span>
                                      {isEn ? 'Replicas:' : '期望:'} <b>{r.desired}</b>
                                    </span>
                                  </>
                                )}
                              </div>
                              <div className="k8s-wl-card-age">{formatAge(r.creationTimestamp)}</div>
                              <CodeSandboxOutlined className="k8s-wl-card-icon" />
                            </>
                          );

                          if (supportsBatchImage && batchSelectMode) {
                            return (
                              <div
                                key={rowKey}
                                role="checkbox"
                                aria-checked={isSelected}
                                tabIndex={0}
                                className={cardClass}
                                onClick={() => toggleWorkloadKey(rowKey)}
                                onKeyDown={(e) => {
                                  if (e.key === ' ' || e.key === 'Enter') {
                                    e.preventDefault();
                                    toggleWorkloadKey(rowKey);
                                  }
                                }}
                              >
                                {cardBody}
                              </div>
                            );
                          }

                          return (
                            <button
                              key={rowKey}
                              type="button"
                              className={cardClass}
                              onClick={() => openDetailRoute(r)}
                            >
                              {cardBody}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </Flex>
            )}
          </div>
        </Spin>
      ) : (
      <Table<WorkloadSummary>
        size="middle"
        rowKey={(r) => `${r.namespace}/${r.name}`}
        loading={loading}
        dataSource={items}
        scroll={{ x: 1160 }}
        pagination={tablePagination}
        rowSelection={supportsBatchImage ? workloadRowSelection : undefined}
        columns={[
          {
            title: isEn ? 'Name' : '名称',
            dataIndex: 'name',
            width: 220,
            ellipsis: true,
            sorter: (a, b) => compareText(a.name, b.name),
            render: (v: string, r) => (
              <Tooltip title={v}>
                <a className="mono-text" onClick={() => openDetailRoute(r)}>{v}</a>
              </Tooltip>
            ),
          },
          {
            title: isEn ? 'Namespace' : '命名空间',
            dataIndex: 'namespace',
            width: 130,
            ellipsis: true,
            sorter: (a, b) => compareText(a.namespace, b.namespace),
          },
          {
            title: isEn ? 'Status' : '状态',
            dataIndex: 'status',
            width: 110,
            sorter: (a, b) => compareText(a.status, b.status),
            render: (v: string) => <StatusTag status={v} />,
          },
          kind === 'CronJob'
            ? {
                title: isEn ? 'Schedule' : '调度表达式',
                dataIndex: 'schedule',
                width: 150,
                sorter: (a, b) => compareText(a.schedule, b.schedule),
                render: (v: string) => <span className="mono-text">{v}</span>,
              }
            : {
                title: isEn ? 'Ready' : '副本',
                width: 95,
                sorter: (a, b) => compareRatio(a.ready, a.desired, b.ready, b.desired),
                render: (_, r) => <span className="tabular-nums">{`${r.ready} / ${r.desired}`}</span>,
              },
          {
            title: isEn ? 'Images' : '镜像',
            dataIndex: 'images',
            width: 240,
            ellipsis: true,
            sorter: (a, b) => compareStringList(a.images, b.images),
            render: (imgs: string[]) => (
              <Tooltip title={(imgs || []).join('\n')}>
                <Space size={4}>
                  {(imgs || []).slice(0, 1).map((img) => <Tag key={img} className="mono-text">{shortImage(img)}</Tag>)}
                  {(imgs || []).length > 1 && <Tag>{`+${imgs.length - 1}`}</Tag>}
                </Space>
              </Tooltip>
            ),
          },
          {
            title: isEn ? 'Age' : '存活',
            dataIndex: 'creationTimestamp',
            width: 90,
            sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
            render: formatAge,
          },
          {
            title: isEn ? 'Actions' : '操作',
            width: 255,
            render: (_, r) => {
              const pinKey = `${r.kind}/${r.namespace}/${r.name}`;
              const pinned = isPinned('workload', pinKey);
              return (
                <Space size={4} wrap>
                  <button
                    type="button"
                    className="k8s-action-btn"
                    onClick={() => togglePin({ kind: 'workload', key: pinKey, label: r.name, namespace: r.namespace, workloadKind: r.kind })}
                    title={pinned ? 'Unpin' : 'Pin'}
                  >
                    {pinned ? <PushpinFilled style={{ color: '#0891b2' }} /> : <PushpinOutlined />}
                  </button>
                  {(r.kind === 'Deployment' || r.kind === 'StatefulSet') && (
                    <button type="button" className="k8s-action-btn" onClick={() => { setScaleTarget(r); setScaleVal(r.desired); }}>
                      {isEn ? 'Scale' : '扩缩容'}
                    </button>
                  )}
                  {(r.kind === 'Deployment' || r.kind === 'StatefulSet' || r.kind === 'DaemonSet') && (
                    <>
                      <Popconfirm
                        title={isEn ? `Rollout restart ${r.name}?` : `确认滚动重启 ${r.name}？`}
                        onConfirm={() => handleRestart(r)}
                      >
                        <button type="button" className="k8s-action-btn k8s-action-btn--primary">
                          {isEn ? 'Restart' : '重启'}
                        </button>
                      </Popconfirm>
                      <button
                        type="button"
                        className="k8s-action-btn"
                        onClick={() => {
                          setImageTarget(r);
                          const firstContainer = r.containers?.[0];
                          imageForm.setFieldsValue({
                            container: firstContainer?.name || '',
                            image: firstContainer?.image || r.images?.[0] || '',
                          });
                        }}
                      >
                        {isEn ? 'Image' : '镜像'}
                      </button>
                    </>
                  )}
                  {r.kind === 'CronJob' && (
                    <>
                      <Popconfirm
                        title={isEn ? `Trigger Job now from ${r.name}?` : `确认立即触发 ${r.name}？`}
                        onConfirm={() => handleTriggerCronJob(r)}
                      >
                        <button type="button" className="k8s-action-btn k8s-action-btn--primary">
                          {isEn ? 'Trigger' : '触发'}
                        </button>
                      </Popconfirm>
                      <Popconfirm
                        title={r.suspend ? (isEn ? `Resume ${r.name}?` : `确认恢复调度 ${r.name}？`) : (isEn ? `Suspend ${r.name}?` : `确认暂停调度 ${r.name}？`)}
                        onConfirm={() => handleSuspendCronJob(r)}
                      >
                        <button type="button" className="k8s-action-btn">
                          {r.suspend ? (isEn ? 'Resume' : '恢复') : (isEn ? 'Suspend' : '暂停')}
                        </button>
                      </Popconfirm>
                    </>
                  )}
                  <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: r.kind, namespace: r.namespace, name: r.name })}>
                    YAML
                  </button>
                </Space>
              );
            },
          },
        ]}
      />
      )}

      <Modal
        open={Boolean(scaleTarget)}
        title={scaleTarget ? `${isEn ? 'Scale' : '扩缩容'} · ${scaleTarget.name}` : ''}
        onCancel={() => setScaleTarget(null)}
        confirmLoading={scaleBusy}
        onOk={() => void handleScale()}
      >
        <Flex align="center" gap={12}>
          <span>{isEn ? 'Replicas (0-200):' : '目标副本数（0–200）：'}</span>
          <InputNumber min={0} max={200} value={scaleVal} onChange={(v) => setScaleVal(Number(v ?? 0))} />
        </Flex>
      </Modal>

      <Modal
        open={Boolean(imageTarget)}
        title={imageTarget ? `${isEn ? 'Update Image' : '更新镜像'} · ${imageTarget.name}` : ''}
        onCancel={() => setImageTarget(null)}
        confirmLoading={imageBusy}
        onOk={() => void handleUpdateImage()}
      >
        <Form form={imageForm} layout="vertical">
          {imageTarget?.containers && imageTarget.containers.length > 0 ? (
            <Form.Item name="container" label={isEn ? 'Container' : '容器名'}>
              <Select
                options={imageTarget.containers.map((c) => ({
                  value: c.name,
                  label: `${c.name} (${shortImage(c.image)})`,
                }))}
                onChange={(val) => {
                  const found = imageTarget.containers?.find((c) => c.name === val);
                  if (found) {
                    imageForm.setFieldsValue({ image: found.image });
                  }
                }}
              />
            </Form.Item>
          ) : (
            <Form.Item name="container" label={isEn ? 'Container name (optional, defaults to first)' : '容器名（留空默认第一个容器）'}>
              <Input />
            </Form.Item>
          )}
          <Form.Item name="image" label={isEn ? 'Image' : '目标镜像'} rules={[{ required: true }]}>
            <Input className="mono-text" placeholder="registry.example.com/app:v1.2.3" />
          </Form.Item>
        </Form>
      </Modal>

      <BatchUpdateHpaModal
        open={Boolean(batchHpaTargets && batchHpaTargets.length > 0)}
        connectionId={connectionId}
        locale={locale}
        items={batchHpaTargets || []}
        onClose={() => setBatchHpaTargets(null)}
        onUpdated={() => {
          setSelectedHpaKeys([]);
          void load();
        }}
      />

      <BatchUpdateImageModal
        open={batchImageOpen}
        connectionId={connectionId}
        locale={locale}
        items={selectedWorkloads}
        onClose={() => setBatchImageOpen(false)}
        onUpdated={() => {
          setSelectedWorkloadKeys([]);
          void load();
        }}
      />
    </Flex>
  );
};
