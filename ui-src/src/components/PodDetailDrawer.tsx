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
  Tooltip,
  Typography,
} from 'antd';
import { CodeOutlined, FileTextOutlined, FolderOpenOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { ContainerSpecDetail, ContainerSummary, EnvVarSummary, EventItem, PodSummary } from '../types/k8s';
import { formatAge } from '../utils/format';
import { describeEventReason, describeQoS } from '../utils/k8sTerms';
import { compareAge, compareNumber, compareText } from '../utils/tableSort';
import { StatusTag } from './StatusTag';
import { TermTag, TermText } from './TermTag';

interface PodDetailPayload {
  summary: PodSummary;
  containerDetails?: ContainerSpecDetail[];
  events: EventItem[];
}

export const PodDetailDrawer: React.FC = () => {
  const { connectionId, podDetailTarget, closePodDetail, openPodLogs, openPodExec, openPodFileBrowser, openPortForward, openYaml, locale } = useWorkbench();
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
      width="min(1040px, 90vw)"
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
        <Spin spinning={loading}>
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
                    <Descriptions.Item label={isEn ? 'QoS Class' : '服务质量 (QoS)'}>
                      {s.qosClass ? <TermTag term={describeQoS(s.qosClass)} isEn={isEn} /> : '-'}
                    </Descriptions.Item>
                    <Descriptions.Item label={isEn ? 'Age' : '存活时间'}>{formatAge(s.creationTimestamp)}</Descriptions.Item>
                  </Descriptions>

                  <Table<ContainerSummary>
                    size="small"
                    rowKey="name"
                    pagination={false}
                    dataSource={s.containers || []}
                    scroll={{ x: 660 }}
                    columns={[
                      {
                        title: isEn ? 'Container' : '容器',
                        dataIndex: 'name',
                        width: 150,
                        sorter: (a, b) => compareText(a.name, b.name),
                        render: (v: string, r) => (
                          <Space size={4}>
                            <span className="mono-text">{v}</span>
                            {r.init && (
                              <Tooltip title={isEn ? 'Init container runs before main containers' : 'Init 初始化容器，在主容器启动前按序执行'}>
                                <Tag>{isEn ? 'Init' : '初始化'}</Tag>
                              </Tooltip>
                            )}
                          </Space>
                        ),
                      },
                      {
                        title: isEn ? 'Image' : '镜像',
                        dataIndex: 'image',
                        width: 220,
                        ellipsis: true,
                        sorter: (a, b) => compareText(a.image, b.image),
                      },
                      {
                        title: isEn ? 'State' : '状态',
                        width: 120,
                        sorter: (a, b) => compareText(a.reason || (a.ready ? 'Ready' : a.state), b.reason || (b.ready ? 'Ready' : b.state)),
                        render: (_, r) => <StatusTag status={r.reason || (r.ready ? 'Ready' : r.state)} />,
                      },
                      {
                        title: isEn ? 'Restarts' : '重启',
                        dataIndex: 'restartCount',
                        width: 90,
                        sorter: (a, b) => compareNumber(a.restartCount, b.restartCount),
                      },
                      {
                        title: isEn ? 'Actions' : '操作',
                        width: 140,
                        render: (_, r) => (
                          <Space size={4}>
                            <Button size="small" onClick={() => openPodLogs({ namespace: s.namespace, name: s.name, container: r.name })}>
                              {isEn ? 'Logs' : '日志'}
                            </Button>
                            {s.phase === 'Running' && (
                              <Button
                                size="small"
                                icon={<FolderOpenOutlined />}
                                onClick={() => openPodFileBrowser({ namespace: s.namespace, pod: s.name, container: r.name })}
                              />
                            )}
                          </Space>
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
                        {cd.init && <Tag>{isEn ? 'Init' : '初始化容器'}</Tag>}
                        <Tag color="default">{`CPU ${cd.cpuRequest || '-'}/${cd.cpuLimit || '-'}`}</Tag>
                        <Tag color="default">{`${isEn ? 'Mem' : '内存'} ${cd.memRequest || '-'}/${cd.memLimit || '-'}`}</Tag>
                      </Space>
                      {(cd.probes || []).length > 0 && (
                        <Space wrap size={4}>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{isEn ? 'Probes:' : '健康探针:'}</Typography.Text>
                          {cd.probes!.map((p, i) => (
                            <Tooltip key={i} title={p}>
                              <Tag color="cyan" className="k8s-ellipsis-tag">{p}</Tag>
                            </Tooltip>
                          ))}
                        </Space>
                      )}
                      {(cd.volumeMounts || []).length > 0 && (
                        <Space wrap size={4}>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>{isEn ? 'Mounts:' : '挂载卷:'}</Typography.Text>
                          {cd.volumeMounts!.map((vm, i) => (
                            <Tooltip key={i} title={vm}>
                              <Tag className="mono-text k8s-ellipsis-tag">{vm}</Tag>
                            </Tooltip>
                          ))}
                        </Space>
                      )}
                      {(cd.env || []).length > 0 && (
                        <Table<EnvVarSummary>
                          size="small"
                          rowKey="name"
                          pagination={false}
                          dataSource={cd.env}
                          columns={[
                            {
                              title: isEn ? 'Env' : '环境变量',
                              dataIndex: 'name',
                              width: 200,
                              sorter: (a, b) => compareText(a.name, b.name),
                              render: (v: string) => <span className="mono-text">{v}</span>,
                            },
                            {
                              title: isEn ? 'Value / Source' : '值 / 引用源',
                              sorter: (a, b) => compareText(a.source ?? a.value ?? '', b.source ?? b.value ?? ''),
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
                  <Table<EventItem>
                    size="small"
                    rowKey="name"
                    pagination={false}
                    dataSource={data?.events || []}
                    scroll={{ x: 620 }}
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
                        title: isEn ? 'Message' : '消息',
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
