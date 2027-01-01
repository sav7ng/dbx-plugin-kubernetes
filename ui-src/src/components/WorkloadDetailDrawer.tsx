import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Popconfirm,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { CodeOutlined, FileTextOutlined, RollbackOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { EventItem, PodSummary, ReplicaSetRevision, WorkloadLogsResult, WorkloadSummary } from '../types/k8s';
import { formatAge, shortImage } from '../utils/format';
import { describeEventReason } from '../utils/k8sTerms';
import { compareAge, compareNumber, compareRatio, compareStringList, compareText } from '../utils/tableSort';
import { StatusTag } from './StatusTag';
import { TermText } from './TermTag';

interface WorkloadDetailPayload {
  summary: WorkloadSummary;
  object: Record<string, unknown>;
  pods: PodSummary[];
  revisions: ReplicaSetRevision[];
  events: EventItem[];
}

export const WorkloadDetailDrawer: React.FC = () => {
  const {
    connectionId,
    workloadTarget,
    closeWorkloadDetail,
    openPodLogs,
    openPodExec,
    openPodDetail,
    openYaml,
    locale,
    triggerRefresh,
  } = useWorkbench();
  const isEn = locale === 'en';
  const [data, setData] = useState<WorkloadDetailPayload | null>(null);
  const [aggLogs, setAggLogs] = useState<WorkloadLogsResult | null>(null);
  const [aggLoading, setAggLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadAggLogs = useCallback(async () => {
    if (!workloadTarget || !connectionId) return;
    setAggLoading(true);
    try {
      const res = await invokeRPC<WorkloadLogsResult>('k8s/workloads/logs', {
        connectionId,
        kind: workloadTarget.kind,
        namespace: workloadTarget.namespace,
        name: workloadTarget.name,
        tailLines: 80,
      });
      setAggLogs(res);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setAggLoading(false);
    }
  }, [workloadTarget, connectionId]);

  const load = useCallback(async () => {
    if (!workloadTarget || !connectionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<WorkloadDetailPayload>('k8s/workloads/get', {
        connectionId,
        kind: workloadTarget.kind,
        namespace: workloadTarget.namespace,
        name: workloadTarget.name,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [workloadTarget, connectionId]);

  useEffect(() => {
    if (workloadTarget) void load();
    else setData(null);
  }, [workloadTarget, load]);

  const handleRollback = async (revision: number) => {
    if (!workloadTarget) return;
    try {
      await invokeRPC('k8s/workloads/rollback', {
        connectionId,
        namespace: workloadTarget.namespace,
        name: workloadTarget.name,
        revision,
      });
      message.success(isEn ? `Rolled back to revision ${revision}` : `已回滚至版本 #${revision}`);
      triggerRefresh();
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const s = data?.summary;
  const currentRevision = data?.revisions?.[0]?.revision;

  return (
    <Drawer
      width="min(1080px, 90vw)"
      open={Boolean(workloadTarget)}
      onClose={closeWorkloadDetail}
      title={
        workloadTarget ? (
          <Space size={8}>
            <Tag color="cyan">{workloadTarget.kind}</Tag>
            <span className="mono-text">{`${workloadTarget.namespace}/${workloadTarget.name}`}</span>
          </Space>
        ) : null
      }
      extra={
        workloadTarget && (
          <Button
            size="small"
            icon={<CodeOutlined />}
            onClick={() => openYaml({ kind: workloadTarget.kind, namespace: workloadTarget.namespace, name: workloadTarget.name })}
          >
            YAML
          </Button>
        )
      }
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
      ) : s ? (
        <Spin spinning={loading}>
        <Tabs
          items={[
            {
              key: 'overview',
              label: isEn ? 'Overview' : '概览',
              children: (
                <Flex vertical gap={16}>
                  <Descriptions size="small" bordered column={2}>
                    <Descriptions.Item label={isEn ? 'Status' : '状态'}><StatusTag status={s.status} /></Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Replicas' : '副本'}>{`${s.ready} / ${s.desired}`}</Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Namespace' : '命名空间'}><span className="mono-text">{s.namespace}</span></Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Age' : '存活时间'}>{formatAge(s.creationTimestamp)}</Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Images' : '容器镜像'} span={2}>
                      <Space wrap size={[4, 4]}>
                        {(s.images || []).map((img) => (
                          <Tooltip key={img} title={img}>
                            <Tag className="mono-text k8s-ellipsis-tag">{shortImage(img)}</Tag>
                          </Tooltip>
                        ))}
                      </Space>
                    </Descriptions.Item>
                    {s.schedule && (
                      <Descriptions.Item label={isEn ? 'Schedule' : '调度表达式'} span={2}>
                        <span className="mono-text">{s.schedule}</span>
                      </Descriptions.Item>
                    )}
                  </Descriptions>

                  <Typography.Text strong>{isEn ? 'Pods' : '关联 Pods'}</Typography.Text>
                  <Table<PodSummary>
                    size="small"
                    rowKey="name"
                    pagination={false}
                    dataSource={data?.pods || []}
                    scroll={{ x: 700 }}
                    columns={[
                      {
                        title: 'Pod',
                        dataIndex: 'name',
                        width: 240,
                        ellipsis: true,
                        sorter: (a, b) => compareText(a.name, b.name),
                        render: (v: string) => (
                          <a className="mono-text" onClick={() => openPodDetail({ namespace: s.namespace, name: v })}>{v}</a>
                        ),
                      },
                      {
                        title: isEn ? 'Status' : '状态',
                        dataIndex: 'status',
                        width: 120,
                        sorter: (a, b) => compareText(a.status, b.status),
                        render: (v: string) => <StatusTag status={v} />,
                      },
                      {
                        title: isEn ? 'Ready' : '就绪',
                        width: 90,
                        sorter: (a, b) => compareRatio(a.readyContainers, a.totalContainers, b.readyContainers, b.totalContainers),
                        render: (_, r) => `${r.readyContainers}/${r.totalContainers}`,
                      },
                      {
                        title: isEn ? 'Restarts' : '重启',
                        dataIndex: 'restartCount',
                        width: 90,
                        sorter: (a, b) => compareNumber(a.restartCount, b.restartCount),
                      },
                      {
                        title: isEn ? 'Actions' : '操作',
                        width: 170,
                        render: (_, r) => (
                          <Space size={4}>
                            <Button size="small" icon={<FileTextOutlined />} onClick={() => openPodLogs({ namespace: r.namespace, name: r.name })}>
                              {isEn ? 'Logs' : '日志'}
                            </Button>
                            {r.phase === 'Running' && (
                              <Button size="small" onClick={() => openPodExec({ namespace: r.namespace, name: r.name })}>
                                {isEn ? 'Exec' : '终端'}
                              </Button>
                            )}
                          </Space>
                        ),
                      },
                    ]}
                  />
                </Flex>
              ),
            },
            ...(workloadTarget?.kind === 'Deployment'
              ? [
                  {
                    key: 'revisions',
                    label: isEn ? 'Revisions' : '版本历史',
                    children: (
                      <Table<ReplicaSetRevision>
                        size="small"
                        rowKey="name"
                        pagination={false}
                        dataSource={data?.revisions || []}
                        scroll={{ x: 660 }}
                        columns={[
                          {
                            title: 'Rev',
                            dataIndex: 'revision',
                            width: 80,
                            sorter: (a, b) => compareNumber(a.revision, b.revision),
                            render: (v: number) => `#${v}`,
                          },
                          {
                            title: 'ReplicaSet',
                            dataIndex: 'name',
                            width: 220,
                            ellipsis: true,
                            sorter: (a, b) => compareText(a.name, b.name),
                            render: (v: string) => <span className="mono-text">{v}</span>,
                          },
                          {
                            title: isEn ? 'Images' : '镜像',
                            dataIndex: 'images',
                            width: 220,
                            ellipsis: true,
                            sorter: (a, b) => compareStringList(a.images, b.images),
                            render: (imgs: string[]) => (imgs || []).map(shortImage).join(', '),
                          },
                          {
                            title: isEn ? 'Action' : '操作',
                            width: 110,
                            render: (_, r) =>
                              r.revision === currentRevision ? (
                                <Tag color="blue">{isEn ? 'Current' : '当前'}</Tag>
                              ) : (
                                <Popconfirm
                                  title={isEn ? `Rollback to revision #${r.revision}?` : `确认回滚至版本 #${r.revision}？`}
                                  onConfirm={() => handleRollback(r.revision)}
                                >
                                  <Button size="small" icon={<RollbackOutlined />}>
                                    {isEn ? 'Rollback' : '回滚'}
                                  </Button>
                                </Popconfirm>
                              ),
                          },
                        ]}
                      />
                    ),
                  },
                ]
              : []),
            {
              key: 'aggLogs',
              label: isEn ? 'Aggregated Logs' : '聚合日志',
              children: (
                <Flex vertical gap={8}>
                  <Flex justify="space-between" align="center">
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      {aggLogs?.pods?.length
                        ? `${isEn ? 'Showing up to 5 pods' : '最多聚合前 5 个副本 Pod'}: ${aggLogs.pods.join(', ')}`
                        : (isEn ? 'Fetch combined tail logs across replica pods.' : '点击右侧按钮并发拉取多副本 Pod 尾部日志。')}
                    </Typography.Text>
                    <Button size="small" loading={aggLoading} onClick={() => void loadAggLogs()}>
                      {isEn ? 'Load Logs' : '拉取聚合日志'}
                    </Button>
                  </Flex>
                  <Spin spinning={aggLoading} tip={isEn ? 'Loading logs...' : '正在拉取聚合日志...'}>
                    <div className="k8s-terminal k8s-terminal--wrap" style={{ maxHeight: 420 }}>
                      {aggLogs?.content || (isEn ? '(click Load Logs)' : '（点击「拉取聚合日志」加载）')}
                    </div>
                  </Spin>
                </Flex>
              ),
            },
            {
              key: 'events',
              label: isEn ? `Events (${data?.events?.length || 0})` : `事件 (${data?.events?.length || 0})`,
              children:
                (data?.events || []).length === 0 ? (
                  <Empty description={isEn ? 'No recent events' : '暂无近期事件'} />
                ) : (
                  <Table<EventItem>
                    size="small"
                    rowKey="name"
                    pagination={false}
                    dataSource={data?.events || []}
                    scroll={{ x: 660 }}
                    columns={[
                      {
                        title: isEn ? 'Type' : '类型',
                        dataIndex: 'type',
                        width: 90,
                        sorter: (a, b) => compareText(a.type, b.type),
                        render: (v: string) => <StatusTag status={v} />,
                      },
                      {
                        title: isEn ? 'Reason' : '原因',
                        dataIndex: 'reason',
                        width: 155,
                        sorter: (a, b) => compareText(a.reason, b.reason),
                        render: (v: string) => <TermText term={describeEventReason(v)} isEn={isEn} />,
                      },
                      {
                        title: isEn ? 'Message' : '详情',
                        dataIndex: 'message',
                        ellipsis: true,
                        sorter: (a, b) => compareText(a.message, b.message),
                      },
                      {
                        title: isEn ? 'Age' : '时间',
                        dataIndex: 'lastTimestamp',
                        width: 90,
                        sorter: (a, b) => compareAge(a.lastTimestamp, b.lastTimestamp),
                        render: formatAge,
                      },
                    ]}
                  />
                ),
            },
          ]}
        />
        </Spin>
      ) : null}
    </Drawer>
  );
};
