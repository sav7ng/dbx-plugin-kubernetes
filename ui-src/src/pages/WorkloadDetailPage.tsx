import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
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
  ArrowLeftOutlined,
  CheckCircleFilled,
  CodeOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  LeftOutlined,
  RightOutlined,
  RollbackOutlined,
  SwapOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { useNavigate, useParams } from 'react-router-dom';
import { invokeRPC } from '../bridge/dbx';
import { BatchUpdateHpaModal } from '../components/BatchUpdateHpaModal';
import { StatusTag } from '../components/StatusTag';
import { TermTag, TermText } from '../components/TermTag';
import { useWorkbench, type WorkloadTarget } from '../context/WorkbenchContext';
import type {
  EventItem,
  HPASummary,
  IngressSummary,
  PodLogResult,
  PodSummary,
  ReplicaSetRevision,
  ServiceSummary,
  WorkloadLogsResult,
  WorkloadSummary,
} from '../types/k8s';
import { formatAge, formatBytes, formatCPU, shortImage } from '../utils/format';
import {
  describeEventReason,
  describePodCondition,
  describePullPolicy,
  describeServiceType,
  describeStatus,
  describeWorkloadKind,
  formatTermLabel,
} from '../utils/k8sTerms';
import { compareAge, compareNumber, compareText } from '../utils/tableSort';
import { parseServicePort } from '../utils/workloadLayers';

interface WorkloadDetailPayload {
  summary: WorkloadSummary;
  object: Record<string, unknown>;
  pods: PodSummary[];
  revisions: ReplicaSetRevision[];
  events: EventItem[];
  services?: ServiceSummary[];
  ingresses?: IngressSummary[];
  hpa?: HPASummary | null;
}

function downloadTextFile(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const WorkloadDetailPage: React.FC = () => {
  const params = useParams<{ kind: string; namespace: string; name: string }>();
  const navigate = useNavigate();
  const {
    connectionId,
    refreshTick,
    locale,
    openNodeDetail,
    openPodLogs,
    openPodExec,
    openPodFileBrowser,
    openPortForward,
    openYaml,
    triggerRefresh,
  } = useWorkbench();
  const isEn = locale === 'en';

  const kind = (params.kind || 'Deployment') as WorkloadTarget['kind'];
  const ns = decodeURIComponent(params.namespace || '');
  const name = decodeURIComponent(params.name || '');

  const [data, setData] = useState<WorkloadDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<'metadata' | 'runtime' | 'services' | 'ingresses' | 'logs'>('runtime');

  const [selectedRSName, setSelectedRSName] = useState<string>('');
  const [selectedPodName, setSelectedPodName] = useState<string>('');
  const [scaling, setScaling] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [imageSubmitting, setImageSubmitting] = useState(false);
  const [scaleModalBusy, setScaleModalBusy] = useState(false);
  const [downloadingLogKey, setDownloadingLogKey] = useState('');

  const [scaleOpen, setScaleOpen] = useState(false);
  const [scaleVal, setScaleVal] = useState(1);
  const [imageOpen, setImageOpen] = useState(false);
  const [imageForm] = Form.useForm();
  const [hpaEdit, setHpaEdit] = useState<HPASummary | null>(null);

  const [aggLogs, setAggLogs] = useState<WorkloadLogsResult | null>(null);
  const [aggLoading, setAggLoading] = useState(false);

  const load = useCallback(async () => {
    if (!connectionId || !ns || !name) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<WorkloadDetailPayload>('k8s/workloads/get', {
        connectionId,
        kind,
        namespace: ns,
        name,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, kind, ns, name]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const revisions = data?.revisions || [];
  const allPods = data?.pods || [];
  const currentRevision = revisions[0]?.revision;

  // Auto-select latest active ReplicaSet and first child Pod.
  useEffect(() => {
    if (revisions.length > 0 && !revisions.some((r) => r.name === selectedRSName)) {
      const activeRS = revisions.find((r) => r.readyReplicas > 0) || revisions[0];
      setSelectedRSName(activeRS.name);
    }
  }, [revisions, selectedRSName]);

  const visiblePods = useMemo(() => {
    if (kind !== 'Deployment' || !selectedRSName || revisions.length === 0) {
      return allPods;
    }
    const owned = allPods.filter((p) => p.ownerName === selectedRSName);
    return owned.length > 0 || revisions.some((r) => r.name === selectedRSName) ? owned : allPods;
  }, [kind, selectedRSName, revisions, allPods]);

  useEffect(() => {
    if (visiblePods.length === 0) {
      setSelectedPodName('');
      return;
    }
    if (!visiblePods.some((p) => p.name === selectedPodName)) {
      setSelectedPodName(visiblePods[0].name);
    }
  }, [visiblePods, selectedPodName]);

  const selectedPod = useMemo(
    () => visiblePods.find((p) => p.name === selectedPodName) || visiblePods[0] || null,
    [visiblePods, selectedPodName],
  );

  const selectedPodEvents = useMemo(() => {
    if (!selectedPod || !data?.events) return [];
    return data.events.filter((ev) => ev.objectName === selectedPod.name);
  }, [selectedPod, data?.events]);

  const loadAggLogs = useCallback(async () => {
    if (!connectionId || !ns || !name) return;
    setAggLoading(true);
    try {
      const res = await invokeRPC<WorkloadLogsResult>('k8s/workloads/logs', {
        connectionId,
        kind,
        namespace: ns,
        name,
        tailLines: 120,
      });
      setAggLogs(res);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setAggLoading(false);
    }
  }, [connectionId, kind, ns, name]);

  const handleScaleTo = async (targetReplicas: number) => {
    if (!data?.summary || targetReplicas < 0 || targetReplicas > 200) return;
    setScaling(true);
    try {
      await invokeRPC('k8s/workloads/scale', {
        connectionId,
        kind: data.summary.kind,
        namespace: data.summary.namespace,
        name: data.summary.name,
        replicas: targetReplicas,
      });
      message.success(isEn ? `Scaled to ${targetReplicas}` : `已扩缩容至 ${targetReplicas} 副本`);
      triggerRefresh();
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setScaling(false);
    }
  };

  const handleRestart = async () => {
    if (!data?.summary) return;
    setRestarting(true);
    try {
      await invokeRPC('k8s/workloads/restart', {
        connectionId,
        kind: data.summary.kind,
        namespace: data.summary.namespace,
        name: data.summary.name,
      });
      message.success(isEn ? `Restart triggered for ${data.summary.name}` : `已触发滚动重启：${data.summary.name}`);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setRestarting(false);
    }
  };

  const handleUpdateImage = async () => {
    if (!data?.summary) return;
    const vals = await imageForm.validateFields();
    setImageSubmitting(true);
    try {
      await invokeRPC('k8s/workloads/updateImage', {
        connectionId,
        kind: data.summary.kind,
        namespace: data.summary.namespace,
        name: data.summary.name,
        container: vals.container || '',
        image: vals.image,
      });
      message.success(isEn ? 'Image updated' : '镜像更新已提交');
      setImageOpen(false);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setImageSubmitting(false);
    }
  };

  const handleRollback = async (revision: number) => {
    try {
      await invokeRPC('k8s/workloads/rollback', { connectionId, namespace: ns, name, revision });
      message.success(isEn ? `Rolled back to #${revision}` : `已回滚至版本 #${revision}`);
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const confirmDeletePod = (pod: PodSummary) => {
    Modal.confirm({
      title: isEn ? `Delete Pod ${pod.name}?` : `确认删除/重建 Pod ${pod.name}？`,
      content: isEn
        ? 'Controller-managed Pods will be recreated automatically.'
        : '受控制器管理的 Pod 将在删除后自动重建。',
      okText: isEn ? 'Delete' : '确认删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await invokeRPC('k8s/pods/delete', { connectionId, namespace: pod.namespace, name: pod.name });
          message.success(isEn ? `Deleted Pod ${pod.name}` : `已删除 Pod：${pod.name}`);
          void load();
        } catch (err) {
          message.error(err instanceof Error ? err.message : String(err));
        }
      },
    });
  };

  const handleDownloadPodLog = async (pod: PodSummary, containerName?: string) => {
    const key = `${pod.name}:${containerName || ''}`;
    setDownloadingLogKey(key);
    try {
      const res = await invokeRPC<PodLogResult>('k8s/pods/logs', {
        connectionId,
        namespace: pod.namespace,
        name: pod.name,
        container: containerName || '',
        tailLines: 2000,
        timestamps: true,
      });
      downloadTextFile(`${pod.name}${containerName ? `-${containerName}` : ''}.log`, res.content || '');
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingLogKey('');
    }
  };

  const s = data?.summary;
  const canScale = kind === 'Deployment' || kind === 'StatefulSet';
  const canMutateImage = kind === 'Deployment' || kind === 'StatefulSet' || kind === 'DaemonSet';
  const scaleRatio = s && s.desired > 0 ? Math.min(100, Math.round((s.ready / s.desired) * 100)) : 0;

  return (
    <Flex vertical gap={12}>
      {/* Top Action Header (matches Kuboard Screenshot 2; NO Delete Workload button!) */}
      <div className="k8s-wl-detail-header">
        <Flex align="center" gap={10} wrap style={{ minWidth: 0 }}>
          <Button size="small" icon={<ArrowLeftOutlined />} onClick={() => navigate('/workloads')}>
            {isEn ? 'Back' : '返回'}
          </Button>
          <span className="k8s-section-accent" />
          <Tag color="cyan" style={{ margin: 0 }}>{kind}</Tag>
          <Typography.Text strong className="mono-text" style={{ fontSize: 15 }}>{name}</Typography.Text>
          {s && <StatusTag status={s.status} />}
          {s?.description && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{s.description}</Typography.Text>
          )}
        </Flex>
        <Space size={6} wrap>
          <Button size="small" icon={<CodeOutlined />} onClick={() => openYaml({ kind, namespace: ns, name })}>
            {isEn ? 'Preview/Edit YAML' : '查看 / 编辑 YAML'}
          </Button>
          {canMutateImage && s && (
            <Button
              size="small"
              icon={<SwapOutlined />}
              onClick={() => {
                const first = s.containers?.[0];
                imageForm.setFieldsValue({ container: first?.name || '', image: first?.image || s.images?.[0] || '' });
                setImageOpen(true);
              }}
            >
              {isEn ? 'Edit Image' : '调整镜像版本'}
            </Button>
          )}
          {canScale && s && (
            <Button size="small" onClick={() => { setScaleVal(s.desired); setScaleOpen(true); }}>
              {isEn ? 'Scale' : '扩缩容'}
            </Button>
          )}
          <Button
            size="small"
            icon={<FileTextOutlined />}
            onClick={() => {
              setActiveTab('logs');
              void loadAggLogs();
            }}
          >
            {isEn ? 'Agg Logs' : '聚合日志'}
          </Button>
          {canMutateImage && s && (
            <Popconfirm
              title={isEn ? `Rollout restart ${s.name}?` : `确认滚动重启 ${s.name}？`}
              onConfirm={() => handleRestart()}
            >
              <Button size="small" type="primary" icon={<SyncOutlined />} loading={restarting}>
                {isEn ? 'Restart' : '重启'}
              </Button>
            </Popconfirm>
          )}
        </Space>
      </div>

      {error && <Alert type="error" showIcon message={error} />}

      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 64 }}><Spin /></div>
      ) : s ? (
        <Spin spinning={loading}>
        <Tabs
          className="k8s-view-tabs"
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as typeof activeTab)}
          items={[
            {
              key: 'metadata',
              label: isEn ? 'Metadata' : '元数据',
              children: (
                <Flex vertical gap={14}>
                  <Descriptions size="small" bordered column={2}>
                    <Descriptions.Item label={isEn ? 'Kind' : '类型'}>
                      <TermText term={describeWorkloadKind(s.kind)} isEn={isEn} showRawInZh />
                    </Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Namespace' : '命名空间'}><span className="mono-text">{s.namespace}</span></Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Status' : '状态'}><StatusTag status={s.status} /></Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Replicas' : '副本'}>{`${s.ready} / ${s.desired}`}</Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Layer' : '分层'}>{s.layer || (isEn ? 'Default' : '默认')}</Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Age' : '存活时间'}>{formatAge(s.creationTimestamp)}</Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Images' : '容器镜像'} span={2}>
                      <Space wrap size={[4, 4]}>
                        {(s.images || []).map((img) => (
                          <Tooltip key={img} title={img}>
                            <Tag className="mono-text k8s-ellipsis-tag">{img}</Tag>
                          </Tooltip>
                        ))}
                      </Space>
                    </Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Labels' : '标签 (Labels)'} span={2}>
                      <Space wrap size={[4, 4]}>
                        {Object.entries(s.labels || {}).map(([k, v]) => (
                          <Tooltip key={k} title={`${k}=${v}`}>
                            <Tag className="mono-text k8s-ellipsis-tag">{`${k}=${v}`}</Tag>
                          </Tooltip>
                        ))}
                        {Object.keys(s.labels || {}).length === 0 && '-'}
                      </Space>
                    </Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Annotations' : '注解 (Annotations)'} span={2}>
                      <Space wrap size={[4, 4]}>
                        {Object.entries(s.annotations || {}).map(([k, v]) => (
                          <Tooltip key={k} title={`${k}: ${v}`}>
                            <Tag className="mono-text k8s-ellipsis-tag" style={{ maxWidth: 360 }}>{`${k}=${v}`}</Tag>
                          </Tooltip>
                        ))}
                        {Object.keys(s.annotations || {}).length === 0 && '-'}
                      </Space>
                    </Descriptions.Item>
                  </Descriptions>
                </Flex>
              ),
            },
            {
              key: 'runtime',
              label: isEn ? 'Runtime' : '运行时',
              children: (
                <Flex vertical gap={12}>
                  {/* Inline Quick Scale Bar */}
                  <div className="k8s-quick-scale-bar">
                    {canScale && (
                      <Flex align="center" gap={8}>
                        <Typography.Text style={{ fontSize: 12.5 }}>{isEn ? 'Scale:' : '伸缩：'}</Typography.Text>
                        <Button
                          size="small"
                          shape="circle"
                          icon={<LeftOutlined />}
                          disabled={scaling || s.desired <= 0}
                          onClick={() => void handleScaleTo(Math.max(0, s.desired - 1))}
                        />
                        <div className="k8s-scale-meter">
                          <div className="k8s-scale-meter-fill" style={{ width: `${scaleRatio}%` }} />
                          <span className="k8s-scale-meter-text tabular-nums">{`${s.ready} / ${s.desired}`}</span>
                        </div>
                        <Button
                          size="small"
                          shape="circle"
                          icon={<RightOutlined />}
                          disabled={scaling || s.desired >= 200}
                          onClick={() => void handleScaleTo(Math.min(200, s.desired + 1))}
                        />
                        {scaling && <Spin size="small" />}
                      </Flex>
                    )}
                    {data?.hpa ? (
                      <Button size="small" onClick={() => setHpaEdit(data.hpa || null)}>
                        {`HPA: ${data.hpa.minReplicas}-${data.hpa.maxReplicas}`}
                      </Button>
                    ) : (
                      <Tag style={{ margin: 0 }}>{isEn ? 'No HPA' : '未配置自动伸缩'}</Tag>
                    )}
                    <Tag color={data?.events?.length ? 'warning' : 'default'} style={{ margin: 0 }}>
                      {isEn ? `Events Count ${data?.events?.length || 0}` : `关联事件 ${data?.events?.length || 0}`}
                    </Tag>
                  </div>

                  {/* 3-Column Master-Detail Runtime Grid */}
                  <div className="k8s-runtime-grid">
                    {/* Col 1: ReplicaSets Timeline */}
                    <div className="k8s-runtime-col">
                      <div className="k8s-runtime-col-title">
                        <span>{isEn ? 'History Versions' : '历史版本'}</span>
                        {revisions.length > 0 && <Tag style={{ margin: 0 }}>{revisions.length}</Tag>}
                      </div>
                      {kind !== 'Deployment' || revisions.length === 0 ? (
                        <div className="k8s-rs-card k8s-rs-card--active">
                          <div className="k8s-rs-head">
                            <span className="mono-text">{name}</span>
                            <Tag color="cyan" style={{ margin: 0 }}>{kind}</Tag>
                          </div>
                          <div className="k8s-rs-meta tabular-nums">
                            {isEn ? `Desired: ${s.desired}  Ready: ${s.ready}` : `期望: ${s.desired}  就绪: ${s.ready}`}
                          </div>
                        </div>
                      ) : (
                        <div className="k8s-rs-timeline">
                          {revisions.map((rev) => {
                            const isSelected = rev.name === selectedRSName;
                            const isCurrent = rev.revision === currentRevision;
                            return (
                              <div key={rev.name} className="k8s-rs-item">
                                <span className={`k8s-rs-dot ${isSelected ? 'k8s-rs-dot--active' : rev.readyReplicas > 0 ? 'k8s-rs-dot--ready' : ''}`} />
                                <div
                                  role="button"
                                  tabIndex={0}
                                  className={`k8s-rs-card ${isSelected ? 'k8s-rs-card--active' : ''}`}
                                  onClick={() => setSelectedRSName(rev.name)}
                                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedRSName(rev.name); }}
                                >
                                  <div className="k8s-rs-head">
                                    <span className="mono-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {rev.name}
                                    </span>
                                    <span className="k8s-rs-rev">{`#${rev.revision}`}</span>
                                  </div>
                                  <div className="k8s-rs-meta tabular-nums">
                                    {isEn
                                      ? `Desired: ${rev.replicas}  Ready: ${rev.readyReplicas} · ${formatAge(rev.creationTimestamp)}`
                                      : `期望: ${rev.replicas}  就绪: ${rev.readyReplicas} · ${formatAge(rev.creationTimestamp)}`}
                                  </div>
                                  <div className="k8s-rs-actions">
                                    <button
                                      type="button"
                                      className="k8s-rs-link"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openYaml({ kind: 'ReplicaSet', namespace: ns, name: rev.name });
                                      }}
                                    >
                                      YAML
                                    </button>
                                    {!isCurrent && (
                                      <Popconfirm
                                        title={isEn ? `Rollback to #${rev.revision}?` : `确认回滚至版本 #${rev.revision}？`}
                                        onConfirm={() => handleRollback(rev.revision)}
                                      >
                                        <button
                                          type="button"
                                          className="k8s-rs-link"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <RollbackOutlined /> {isEn ? 'Rollback' : '回滚'}
                                        </button>
                                      </Popconfirm>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Col 2: Children Pods */}
                    <div className="k8s-runtime-col">
                      <div className="k8s-runtime-col-title">
                        <span>{isEn ? 'Children Pods' : '所属 Pods'}</span>
                        <Tag style={{ margin: 0 }}>{visiblePods.length}</Tag>
                      </div>
                      {visiblePods.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'No Pods' : '暂无 Pod'} />
                      ) : (
                        <Flex vertical gap={8}>
                          {visiblePods.map((pod) => {
                            const active = selectedPod?.name === pod.name;
                            return (
                              <div
                                key={pod.name}
                                role="button"
                                tabIndex={0}
                                className={`k8s-pod-card ${active ? 'k8s-pod-card--active' : ''}`}
                                onClick={() => setSelectedPodName(pod.name)}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedPodName(pod.name); }}
                              >
                                <div className="k8s-pod-card-top">
                                  <span className="mono-text k8s-pod-card-name">{pod.name}</span>
                                  <span className="k8s-pod-card-status" title={pod.status}>
                                    {formatTermLabel(describeStatus(pod.status), isEn)}
                                  </span>
                                </div>
                                <div className="k8s-pod-card-ips tabular-nums">
                                  <span>{formatAge(pod.creationTimestamp)}</span>
                                  {pod.podIp && (
                                    <Tooltip title={isEn ? 'Pod IP (Container)' : '容器 IP (Pod IP)'}>
                                      <span className="k8s-ip-pill"><b>C</b>{pod.podIp}</span>
                                    </Tooltip>
                                  )}
                                  {pod.hostIp && (
                                    <Tooltip title={isEn ? 'Host IP (Node)' : '宿主机节点 IP (Host IP)'}>
                                      <span className="k8s-ip-pill k8s-ip-pill--host"><b>H</b>{pod.hostIp}</span>
                                    </Tooltip>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </Flex>
                      )}
                    </div>

                    {/* Col 3: Selected Pod & Container Inspector */}
                    <div className="k8s-runtime-col k8s-runtime-col--wide">
                      {!selectedPod ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={isEn ? 'Select a Pod to inspect' : '选择左侧 Pod 查看详情'} />
                      ) : (
                        <Flex vertical gap={12}>
                          {/* Pod Events Mini-table */}
                          <div className="k8s-inspector-box">
                            <div className="k8s-inspector-head">{isEn ? 'Pod Events' : 'Pod 事件'}</div>
                            {selectedPodEvents.length === 0 ? (
                              <Typography.Text type="secondary" style={{ fontSize: 12, padding: '8px 10px', display: 'block' }}>
                                {isEn ? 'No event is involved with the Pod' : '暂无与该 Pod 关联的事件'}
                              </Typography.Text>
                            ) : (
                              <Table<EventItem>
                                size="small"
                                rowKey={(r) => `${r.namespace}/${r.name}`}
                                pagination={false}
                                dataSource={selectedPodEvents}
                                scroll={{ x: 460 }}
                                columns={[
                                  {
                                    title: isEn ? 'Reason' : '原因',
                                    dataIndex: 'reason',
                                    width: 130,
                                    sorter: (a, b) => compareText(a.reason, b.reason),
                                    render: (v: string) => <TermText term={describeEventReason(v)} isEn={isEn} />,
                                  },
                                  { title: isEn ? 'Count' : '次数', dataIndex: 'count', width: 65, sorter: (a, b) => compareNumber(a.count, b.count) },
                                  { title: isEn ? 'Message' : '详情', dataIndex: 'message', ellipsis: true },
                                  { title: isEn ? 'Age' : '时间', dataIndex: 'lastTimestamp', width: 70, sorter: (a, b) => compareAge(a.lastTimestamp, b.lastTimestamp), render: formatAge },
                                ]}
                              />
                            )}
                          </div>

                          {/* Pod Summary & Conditions */}
                          <div className="k8s-inspector-box">
                            <div className="k8s-inspector-banner">
                              <span className="mono-text" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {`Pod  ${selectedPod.name}`}
                              </span>
                              <Space size={6} style={{ marginLeft: 'auto', flexShrink: 0 }}>
                                <span style={{ fontSize: 11, opacity: 0.85 }}>{formatAge(selectedPod.creationTimestamp)}</span>
                                <button
                                  type="button"
                                  className="k8s-banner-action"
                                  onClick={() => openYaml({ kind: 'Pod', namespace: selectedPod.namespace, name: selectedPod.name })}
                                >
                                  Pod YAML
                                </button>
                                <button
                                  type="button"
                                  className="k8s-banner-action k8s-banner-action--danger"
                                  onClick={() => confirmDeletePod(selectedPod)}
                                >
                                  <DeleteOutlined /> {isEn ? 'Delete Pod' : '重建 Pod'}
                                </button>
                              </Space>
                            </div>

                            <div className="k8s-pod-meta-grid">
                              <div>
                                <div className="k8s-meta-label">{isEn ? 'HostingNode' : '所在节点'}</div>
                                {selectedPod.nodeName ? (
                                  <Tooltip title={selectedPod.nodeName}>
                                    <a className="mono-text" onClick={() => openNodeDetail(selectedPod.nodeName)}>{selectedPod.nodeName}</a>
                                  </Tooltip>
                                ) : '-'}
                              </div>
                              <div>
                                <div className="k8s-meta-label">Pod IP</div>
                                <span className="mono-text">{selectedPod.podIp || '-'}</span>
                              </div>
                              <div>
                                <div className="k8s-meta-label">{isEn ? 'Status' : '状态'}</div>
                                <StatusTag status={selectedPod.status} />
                              </div>
                            </div>

                            {(selectedPod.conditions || []).length > 0 && (
                              <div className="k8s-pod-conditions">
                                {selectedPod.conditions!.map((cond) => (
                                  <div key={cond.type} className="k8s-pod-cond-row">
                                    <Space size={6}>
                                      <CheckCircleFilled style={{ color: cond.status === 'True' ? '#10b981' : '#a1a1aa' }} />
                                      <span style={{ fontWeight: 500 }}>
                                        <TermText term={describePodCondition(cond.type)} isEn={isEn} />
                                      </span>
                                    </Space>
                                    <span className="mono-text" style={{ color: 'var(--k8s-text-tertiary)', fontSize: 11.5 }}>
                                      {cond.lastTransitionTime ? dayjs(cond.lastTransitionTime).format('YYYY-MM-DD HH:mm:ss') : cond.status}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Container Cards */}
                          {(selectedPod.containers || []).map((c) => (
                            <div key={c.name} className="k8s-container-card">
                              <div className="k8s-container-card-top">
                                <Space size={8}>
                                  <Tag color={c.init ? 'default' : 'cyan'} style={{ margin: 0 }}>
                                    {c.init ? (isEn ? 'Init' : '初始化容器') : (isEn ? 'Container' : '主容器')}
                                  </Tag>
                                  <Typography.Text strong className="mono-text">{c.name}</Typography.Text>
                                  <StatusTag status={c.reason || c.state} />
                                </Space>
                                {selectedPod.metricsAvailable && (
                                  <Typography.Text className="tabular-nums" style={{ fontSize: 12, color: 'var(--k8s-text-secondary)' }}>
                                    {`CPU ${formatCPU(c.cpuUsageMilli)} / ${isEn ? 'Mem' : '内存'} ${formatBytes(c.memUsageBytes)}`}
                                  </Typography.Text>
                                )}
                              </div>
                              <div className="k8s-container-card-detail">
                                <Tooltip title={c.image}>
                                  <span className="mono-text" style={{ fontSize: 12 }}>{shortImage(c.image)}</span>
                                </Tooltip>
                                {c.imagePullPolicy && <TermTag term={describePullPolicy(c.imagePullPolicy)} isEn={isEn} style={{ margin: 0 }} />}
                                <StatusTag status={c.ready ? 'Ready' : 'NotReady'} style={{ margin: 0 }} />
                                <Tag style={{ margin: 0 }}>{`${isEn ? 'Restarts' : '重启'}: ${c.restartCount}`}</Tag>
                                {c.startedAt && (
                                  <span style={{ fontSize: 11.5, color: 'var(--k8s-text-tertiary)' }}>
                                    {`${isEn ? 'Started' : '启动'}: ${formatAge(c.startedAt)}`}
                                  </span>
                                )}
                              </div>
                              <div className="k8s-container-actions">
                                {selectedPod.phase === 'Running' && (
                                  <Button
                                    size="small"
                                    type="primary"
                                    style={{ background: '#10b981', borderColor: '#10b981' }}
                                    icon={<FolderOpenOutlined />}
                                    onClick={() => openPodFileBrowser({ namespace: selectedPod.namespace, pod: selectedPod.name, container: c.name })}
                                  >
                                    {isEn ? 'Browse Files' : '文件浏览器'}
                                  </Button>
                                )}
                                <Button
                                  size="small"
                                  icon={<DownloadOutlined />}
                                  loading={downloadingLogKey === `${selectedPod.name}:${c.name}`}
                                  onClick={() => void handleDownloadPodLog(selectedPod, c.name)}
                                >
                                  {isEn ? 'Download Log' : '下载日志'}
                                </Button>
                                <Button
                                  size="small"
                                  icon={<FileTextOutlined />}
                                  onClick={() => openPodLogs({ namespace: selectedPod.namespace, name: selectedPod.name, container: c.name })}
                                >
                                  {isEn ? 'Tail Log' : '实时日志'}
                                </Button>
                                {selectedPod.phase === 'Running' && (
                                  <Button
                                    size="small"
                                    danger
                                    icon={<ThunderboltOutlined />}
                                    onClick={() => openPodExec({ namespace: selectedPod.namespace, name: selectedPod.name, container: c.name })}
                                  >
                                    {isEn ? 'Terminal' : '终端'}
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </Flex>
                      )}
                    </div>
                  </div>
                </Flex>
              ),
            },
            {
              key: 'services',
              label: `${isEn ? 'Services' : '服务'} (${data?.services?.length || 0})`,
              children: (
                <Table<ServiceSummary>
                  size="small"
                  rowKey={(r) => `${r.namespace}/${r.name}`}
                  pagination={false}
                  dataSource={data?.services || []}
                  scroll={{ x: 820 }}
                  columns={[
                    { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 200, render: (v: string) => <span className="mono-text">{v}</span> },
                    { title: isEn ? 'Type' : '类型', dataIndex: 'type', width: 125, render: (v: string, r) => <TermTag term={describeServiceType(r.clusterIp === 'None' ? 'Headless' : v)} isEn={isEn} /> },
                    { title: 'Cluster IP', dataIndex: 'clusterIp', width: 130, render: (v: string) => <span className="mono-text">{v || '-'}</span> },
                    {
                      title: isEn ? 'Ports' : '端口',
                      dataIndex: 'ports',
                      render: (ports: string[]) => (
                        <Space wrap size={[6, 4]}>
                          {(ports || []).map((p) => {
                            const parsed = parseServicePort(p);
                            return (
                              <span key={p} className="k8s-port-pill mono-text">
                                <span className="k8s-port-pill-port">{parsed.port}</span>
                                {parsed.nodePort && <span className="k8s-port-pill-node">{parsed.nodePort}</span>}
                                <span className="k8s-port-pill-proto">{parsed.protocol}</span>
                              </span>
                            );
                          })}
                        </Space>
                      ),
                    },
                    {
                      title: isEn ? 'Actions' : '操作',
                      width: 140,
                      render: (_, r) => (
                        <Space size={4}>
                          <button
                            type="button"
                            className="k8s-action-btn k8s-action-btn--primary"
                            onClick={() => openPortForward({ namespace: r.namespace, serviceName: r.name, defaultPort: Number(r.ports?.[0]?.split(/[:/]/)[0]) || 80 })}
                          >
                            {isEn ? 'Forward' : '转发'}
                          </button>
                          <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Service', namespace: r.namespace, name: r.name })}>
                            YAML
                          </button>
                        </Space>
                      ),
                    },
                  ]}
                />
              ),
            },
            {
              key: 'ingresses',
              label: `${isEn ? 'Ingresses' : '应用路由'} (${data?.ingresses?.length || 0})`,
              children: (
                <Table<IngressSummary>
                  size="small"
                  rowKey={(r) => `${r.namespace}/${r.name}`}
                  pagination={false}
                  dataSource={data?.ingresses || []}
                  scroll={{ x: 760 }}
                  columns={[
                    { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 200, render: (v: string) => <span className="mono-text">{v}</span> },
                    { title: 'Class', dataIndex: 'ingressClass', width: 110, render: (v: string) => v || '-' },
                    { title: 'Hosts', dataIndex: 'hosts', ellipsis: true, render: (h: string[]) => (h || []).join(', ') || '*' },
                    { title: 'TLS', dataIndex: 'tls', width: 70, render: (ok: boolean) => (ok ? <Tag color="success">TLS</Tag> : '-') },
                    { title: 'YAML', width: 80, render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Ingress', namespace: r.namespace, name: r.name })}>YAML</button> },
                  ]}
                />
              ),
            },
            {
              key: 'logs',
              label: isEn ? 'Aggregated Logs' : '聚合日志',
              children: (
                <Flex vertical gap={8}>
                  <Flex justify="space-between" align="center">
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {aggLogs?.pods?.length
                        ? `${isEn ? 'Showing up to 5 pods' : '最多聚合前 5 个副本 Pod'}: ${aggLogs.pods.join(', ')}`
                        : (isEn ? 'Click Load Logs to fetch combined tail logs.' : '点击右侧按钮拉取多副本 Pod 聚合日志。')}
                    </Typography.Text>
                    <Button size="small" loading={aggLoading} onClick={() => void loadAggLogs()}>
                      {isEn ? 'Load Logs' : '拉取聚合日志'}
                    </Button>
                  </Flex>
                  <Spin spinning={aggLoading} tip={isEn ? 'Loading aggregated logs...' : '正在拉取聚合日志...'}>
                    <div className="k8s-terminal k8s-terminal--wrap" style={{ maxHeight: 480 }}>
                      {aggLogs?.content || (isEn ? '(click Load Logs)' : '（点击「拉取聚合日志」加载）')}
                    </div>
                  </Spin>
                </Flex>
              ),
            },
          ]}
        />
        </Spin>
      ) : null}

      <Modal
        open={scaleOpen}
        title={`${isEn ? 'Scale' : '扩缩容'} · ${name}`}
        onCancel={() => setScaleOpen(false)}
        confirmLoading={scaleModalBusy}
        onOk={async () => {
          setScaleModalBusy(true);
          try {
            await handleScaleTo(scaleVal);
            setScaleOpen(false);
          } finally {
            setScaleModalBusy(false);
          }
        }}
      >
        <Flex align="center" gap={12}>
          <span>{isEn ? 'Replicas (0-200):' : '目标副本数（0–200）：'}</span>
          <InputNumber min={0} max={200} value={scaleVal} onChange={(v) => setScaleVal(Number(v ?? 0))} />
        </Flex>
      </Modal>

      <Modal
        open={imageOpen}
        title={`${isEn ? 'Update Image' : '调整镜像版本'} · ${name}`}
        onCancel={() => setImageOpen(false)}
        confirmLoading={imageSubmitting}
        onOk={() => void handleUpdateImage()}
      >
        <Form form={imageForm} layout="vertical">
          {s?.containers && s.containers.length > 0 ? (
            <Form.Item name="container" label={isEn ? 'Container' : '容器名'}>
              <Select
                options={s.containers.map((c) => ({ value: c.name, label: `${c.name} (${shortImage(c.image)})` }))}
                onChange={(val) => {
                  const found = s.containers?.find((c) => c.name === val);
                  if (found) imageForm.setFieldsValue({ image: found.image });
                }}
              />
            </Form.Item>
          ) : (
            <Form.Item name="container" label={isEn ? 'Container name' : '容器名'}>
              <Input />
            </Form.Item>
          )}
          <Form.Item name="image" label={isEn ? 'Image' : '目标镜像'} rules={[{ required: true }]}>
            <Input className="mono-text" />
          </Form.Item>
        </Form>
      </Modal>

      <BatchUpdateHpaModal
        open={Boolean(hpaEdit)}
        connectionId={connectionId}
        locale={locale}
        items={hpaEdit ? [hpaEdit] : []}
        onClose={() => setHpaEdit(null)}
        onUpdated={() => {
          setHpaEdit(null);
          void load();
        }}
      />
    </Flex>
  );
};
