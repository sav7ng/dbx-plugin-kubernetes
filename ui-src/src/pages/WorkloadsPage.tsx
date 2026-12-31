import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from 'antd';
import {
  PushpinFilled,
  PushpinOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench, type WorkloadTarget } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { HPASummary, WorkloadSummary } from '../types/k8s';
import { formatAge, shortImage } from '../utils/format';

type WorkloadKind = WorkloadTarget['kind'] | 'HPA';

export const WorkloadsPage: React.FC = () => {
  const {
    connectionId,
    namespace,
    refreshTick,
    locale,
    openWorkloadDetail,
    openYaml,
    isPinned,
    togglePin,
  } = useWorkbench();
  const isEn = locale === 'en';

  const [kind, setKind] = useState<WorkloadKind>('Deployment');
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<WorkloadSummary[]>([]);
  const [hpas, setHpas] = useState<HPASummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [scaleTarget, setScaleTarget] = useState<WorkloadSummary | null>(null);
  const [scaleVal, setScaleVal] = useState(1);
  const [imageTarget, setImageTarget] = useState<WorkloadSummary | null>(null);
  const [imageForm] = Form.useForm();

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
    }
  };

  const handleUpdateImage = async () => {
    if (!imageTarget) return;
    const vals = await imageForm.validateFields();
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
          { key: 'Deployment', label: 'Deployments' },
          { key: 'StatefulSet', label: 'StatefulSets' },
          { key: 'DaemonSet', label: 'DaemonSets' },
          { key: 'Job', label: 'Jobs' },
          { key: 'CronJob', label: 'CronJobs' },
          { key: 'HPA', label: 'HPAs' },
        ]}
      />

      <div className="k8s-filter-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={isEn ? 'Filter by name...' : '按名称搜索...'}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 260 }}
        />
      </div>

      {kind === 'HPA' ? (
        <Table<HPASummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={hpas}
          scroll={{ x: 880 }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 200, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
            { title: 'Target', dataIndex: 'targetRef', width: 200, ellipsis: true, render: (v: string) => <Tag color="cyan">{v}</Tag> },
            { title: 'Min / Max', width: 100, render: (_, r) => <span className="tabular-nums">{`${r.minReplicas} - ${r.maxReplicas}`}</span> },
            { title: isEn ? 'Replicas' : '当前/期望', width: 100, render: (_, r) => <span className="tabular-nums">{`${r.currentReplicas} / ${r.desiredReplicas}`}</span> },
            { title: 'Metrics', dataIndex: 'metricsSummary', width: 150, ellipsis: true },
            {
              title: 'YAML',
              width: 80,
              render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'HorizontalPodAutoscaler', namespace: r.namespace, name: r.name })}>YAML</button>,
            },
          ]}
        />
      ) : (
      <Table
        size="middle"
        rowKey={(r) => `${r.namespace}/${r.name}`}
        loading={loading}
        dataSource={items}
        scroll={{ x: 1080 }}
        pagination={{ pageSize: 20 }}
        columns={[
          {
            title: isEn ? 'Name' : '名称',
            dataIndex: 'name',
            width: 220,
            ellipsis: true,
            render: (v: string, r) => (
              <Tooltip title={v}>
                <a className="mono-text" onClick={() => openWorkloadDetail({ kind: r.kind, namespace: r.namespace, name: v })}>{v}</a>
              </Tooltip>
            ),
          },
          { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
          { title: isEn ? 'Status' : '状态', dataIndex: 'status', width: 110, render: (v: string) => <StatusTag status={v} /> },
          kind === 'CronJob'
            ? { title: 'Schedule', dataIndex: 'schedule', width: 150, render: (v: string) => <span className="mono-text">{v}</span> }
            : {
                title: isEn ? 'Ready' : '副本',
                width: 90,
                render: (_, r) => <span className="tabular-nums">{`${r.ready} / ${r.desired}`}</span>,
              },
          {
            title: isEn ? 'Images' : '镜像',
            dataIndex: 'images',
            width: 240,
            ellipsis: true,
            render: (imgs: string[]) => (
              <Tooltip title={(imgs || []).join('\n')}>
                <Space size={4}>
                  {(imgs || []).slice(0, 1).map((img) => <Tag key={img} className="mono-text">{shortImage(img)}</Tag>)}
                  {(imgs || []).length > 1 && <Tag>{`+${imgs.length - 1}`}</Tag>}
                </Space>
              </Tooltip>
            ),
          },
          { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 75, render: formatAge },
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
                        onConfirm={() => void handleRestart(r)}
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
                          imageForm.setFieldsValue({ container: '', image: r.images?.[0] || '' });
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
                        onConfirm={() => void handleTriggerCronJob(r)}
                      >
                        <button type="button" className="k8s-action-btn k8s-action-btn--primary">
                          {isEn ? 'Trigger' : '触发'}
                        </button>
                      </Popconfirm>
                      <Popconfirm
                        title={r.suspend ? (isEn ? `Resume ${r.name}?` : `确认恢复调度 ${r.name}？`) : (isEn ? `Suspend ${r.name}?` : `确认暂停调度 ${r.name}？`)}
                        onConfirm={() => void handleSuspendCronJob(r)}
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
        onOk={() => void handleUpdateImage()}
      >
        <Form form={imageForm} layout="vertical">
          <Form.Item name="container" label={isEn ? 'Container name (optional, defaults to first)' : '容器名（留空默认第一个容器）'}>
            <Input />
          </Form.Item>
          <Form.Item name="image" label={isEn ? 'Image' : '目标镜像'} rules={[{ required: true }]}>
            <Input placeholder="registry.example.com/app:v1.2.3" />
          </Form.Item>
        </Form>
      </Modal>
    </Flex>
  );
};
