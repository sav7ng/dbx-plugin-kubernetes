import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Drawer,
  Empty,
  Flex,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import { CodeOutlined, FileTextOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { ContainerSpecDetail, EventItem, PodSummary } from '../types/k8s';
import { formatAge } from '../utils/format';
import { StatusTag } from './StatusTag';

interface PodDetailPayload {
  summary: PodSummary;
  containerDetails?: ContainerSpecDetail[];
  events: EventItem[];
}

export const PodDetailDrawer: React.FC = () => {
  const { connectionId, podDetailTarget, closePodDetail, openPodLogs, openPodExec, openPortForward, openYaml, locale } = useWorkbench();
  const isEn = locale === 'en';
  const [data, setData] = useState<PodDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!podDetailTarget || !connectionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<PodDetailPayload>('k8s/pods/get', {
        connectionId,
        namespace: podDetailTarget.namespace,
        name: podDetailTarget.name,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [podDetailTarget, connectionId]);

  useEffect(() => {
    if (podDetailTarget) void load();
    else setData(null);
  }, [podDetailTarget, load]);

  const s = data?.summary;

  return (
    <Drawer
      width={780}
      open={Boolean(podDetailTarget)}
      onClose={closePodDetail}
      title={podDetailTarget ? <span className="mono-text">{`${podDetailTarget.namespace}/${podDetailTarget.name}`}</span> : null}
      extra={
        podDetailTarget && (
          <Space>
            <Button size="small" icon={<FileTextOutlined />} onClick={() => openPodLogs(podDetailTarget)}>
              {isEn ? 'Logs' : '日志'}
            </Button>
            {s?.phase === 'Running' && (
              <>
                <Button size="small" icon={<ThunderboltOutlined />} onClick={() => openPodExec(podDetailTarget)}>
                  {isEn ? 'Terminal' : '终端'}
                </Button>
                <Button size="small" onClick={() => openPortForward({ namespace: podDetailTarget.namespace, pod: podDetailTarget.name, defaultPort: Number(s.containers?.[0]?.ports?.[0]?.split('/')[0]) || 8080 })}>
                  {isEn ? 'Forward' : '转发'}
                </Button>
              </>
            )}
            <Button size="small" icon={<CodeOutlined />} onClick={() => openYaml({ kind: 'Pod', ...podDetailTarget })}>
              YAML
            </Button>
          </Space>
        )
      }
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
      ) : s ? (
        <Tabs
          items={[
            {
              key: 'overview',
              label: isEn ? 'Overview' : '概览与容器',
              children: (
                <Flex vertical gap={16}>
                  <Descriptions size="small" bordered column={2}>
                    <Descriptions.Item label={isEn ? 'Status' : '状态'}><StatusTag status={s.status} /></Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Ready' : '就绪'}>{`${s.readyContainers}/${s.totalContainers}`}</Descriptions.Item>
                    <Descriptions.Item label="Pod IP"><span className="mono-text">{s.podIp || '-'}</span></Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Node' : '节点'}><span className="mono-text">{s.nodeName || '-'}</span></Descriptions.Item>
                    <Descriptions.Item label="QoS">{s.qosClass || '-'}</Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Age' : '存活时间'}>{formatAge(s.creationTimestamp)}</Descriptions.Item>
                  </Descriptions>

                  <Table
                    size="small"
                    rowKey="name"
                    pagination={false}
                    dataSource={s.containers || []}
                    scroll={{ x: 640 }}
                    columns={[
                      { title: isEn ? 'Container' : '容器', dataIndex: 'name', width: 150, render: (v: string, r) => <Space size={4}><span className="mono-text">{v}</span>{r.init && <Tag>init</Tag>}</Space> },
                      { title: isEn ? 'Image' : '镜像', dataIndex: 'image', width: 220, ellipsis: true },
                      { title: isEn ? 'State' : '状态', width: 120, render: (_, r) => <StatusTag status={r.reason || (r.ready ? 'Ready' : r.state)} /> },
                      { title: isEn ? 'Restarts' : '重启', dataIndex: 'restartCount', width: 70 },
                      {
                        title: isEn ? 'Logs' : '日志',
                        width: 80,
                        render: (_, r) => (
                          <Button size="small" onClick={() => openPodLogs({ namespace: s.namespace, name: s.name, container: r.name })}>
                            {isEn ? 'View' : '查看'}
                          </Button>
                        ),
                      },
                    ]}
                  />
                </Flex>
              ),
            },
            {
              key: 'specs',
              label: isEn ? 'Env / Probes / Mounts' : '环境 / 探针 / 卷',
              children: (
                <Flex vertical gap={16}>
                  {(data?.containerDetails || []).map((cd) => (
                    <Flex key={cd.name} vertical gap={8} style={{ border: '1px solid var(--k8s-border-subtle)', borderRadius: 8, padding: 12 }}>
                      <Space>
                        <Typography.Text strong className="mono-text">{cd.name}</Typography.Text>
                        {cd.init && <Tag>init</Tag>}
                        <Tag color="default">{`CPU ${cd.cpuRequest || '-'}/${cd.cpuLimit || '-'}`}</Tag>
                        <Tag color="default">{`Mem ${cd.memRequest || '-'}/${cd.memLimit || '-'}`}</Tag>
                      </Space>
                      {(cd.probes || []).length > 0 && (
                        <Space wrap size={4}>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>Probes:</Typography.Text>
                          {cd.probes!.map((p, i) => <Tag key={i} color="cyan">{p}</Tag>)}
                        </Space>
                      )}
                      {(cd.volumeMounts || []).length > 0 && (
                        <Space wrap size={4}>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>Mounts:</Typography.Text>
                          {cd.volumeMounts!.map((vm, i) => <Tag key={i} className="mono-text">{vm}</Tag>)}
                        </Space>
                      )}
                      {(cd.env || []).length > 0 && (
                        <Table
                          size="small"
                          rowKey="name"
                          pagination={false}
                          dataSource={cd.env}
                          columns={[
                            { title: 'Env', dataIndex: 'name', width: 200, render: (v: string) => <span className="mono-text">{v}</span> },
                            {
                              title: isEn ? 'Value / Source' : '值 / 引用源',
                              render: (_, ev) =>
                                ev.source ? (
                                  <Tag color="blue" className="mono-text">{ev.source}</Tag>
                                ) : (
                                  <span className="mono-text">{ev.value ?? ''}</span>
                                ),
                            },
                          ]}
                        />
                      )}
                    </Flex>
                  ))}
                </Flex>
              ),
            },
            {
              key: 'events',
              label: `${isEn ? 'Events' : '事件'} (${data?.events?.length || 0})`,
              children:
                (data?.events || []).length === 0 ? (
                  <Empty description={isEn ? 'No events' : '暂无事件'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
                ) : (
                  <Table
                    size="small"
                    rowKey="name"
                    pagination={false}
                    dataSource={data?.events || []}
                    scroll={{ x: 600 }}
                    columns={[
                      { title: isEn ? 'Type' : '类型', dataIndex: 'type', width: 90, render: (v: string) => <StatusTag status={v} /> },
                      { title: isEn ? 'Reason' : '原因', dataIndex: 'reason', width: 130 },
                      { title: isEn ? 'Message' : '消息', dataIndex: 'message', ellipsis: true },
                      { title: isEn ? 'Age' : '时间', dataIndex: 'lastTimestamp', width: 80, render: formatAge },
                    ]}
                  />
                ),
            },
          ]}
        />
      ) : null}
    </Drawer>
  );
};
