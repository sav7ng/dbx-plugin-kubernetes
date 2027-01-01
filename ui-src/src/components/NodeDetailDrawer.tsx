import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Flex, Input, Space, Spin, Table, Tag, Tooltip, message } from 'antd';
import { CodeOutlined, FileTextOutlined, PlusOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { PodSummary } from '../types/k8s';
import {
  describeNodeCondition,
  describeTaintEffect,
  formatTermLabel,
  formatTermTooltip,
  isNodeConditionHealthy,
} from '../utils/k8sTerms';
import { compareText } from '../utils/tableSort';
import { StatusTag } from './StatusTag';
import { TermText } from './TermTag';

interface NodeDetailPayload {
  node: Record<string, any>;
  pods: PodSummary[];
}

export const NodeDetailDrawer: React.FC = () => {
  const { connectionId, nodeDetailTarget, closeNodeDetail, openPodLogs, openPodDetail, openYaml, locale } = useWorkbench();
  const isEn = locale === 'en';
  const [data, setData] = useState<NodeDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [newLabelKey, setNewLabelKey] = useState('');
  const [newLabelVal, setNewLabelVal] = useState('');
  const [patchingLabel, setPatchingLabel] = useState(false);

  const load = useCallback(async () => {
    if (!nodeDetailTarget || !connectionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<NodeDetailPayload>('k8s/nodes/get', {
        connectionId,
        name: nodeDetailTarget,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [nodeDetailTarget, connectionId]);

  useEffect(() => {
    if (nodeDetailTarget) void load();
    else setData(null);
  }, [nodeDetailTarget, load]);

  const info = data?.node?.status?.nodeInfo || {};
  const conditions: Array<Record<string, string>> = data?.node?.status?.conditions || [];
  const taints: Array<Record<string, string>> = data?.node?.spec?.taints || [];
  const labels: Record<string, string> = data?.node?.metadata?.labels || {};

  const patchLabel = async (key: string, val: string | null) => {
    if (!nodeDetailTarget || !key.trim()) return;
    setPatchingLabel(true);
    try {
      await invokeRPC('k8s/nodes/updateLabels', {
        connectionId,
        name: nodeDetailTarget,
        labels: { [key.trim()]: val },
      });
      message.success(val === null ? (isEn ? `Removed label ${key}` : `已移除标签 ${key}`) : (isEn ? `Saved label ${key}` : `已保存标签 ${key}`));
      setNewLabelKey('');
      setNewLabelVal('');
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPatchingLabel(false);
    }
  };

  return (
    <Drawer
      width="min(1040px, 90vw)"
      open={Boolean(nodeDetailTarget)}
      onClose={closeNodeDetail}
      title={nodeDetailTarget ? <Space><Tag color="cyan">Node</Tag><span className="mono-text">{nodeDetailTarget}</span></Space> : null}
      extra={
        nodeDetailTarget && (
          <Button size="small" icon={<CodeOutlined />} onClick={() => openYaml({ kind: 'Node', name: nodeDetailTarget })}>
            YAML
          </Button>
        )
      }
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}
      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
      ) : data ? (
        <Spin spinning={loading}>
        <Flex vertical gap={16}>
          <Descriptions size="small" bordered column={2}>
            <Descriptions.Item label="Kubelet">{info.kubeletVersion || '-'}</Descriptions.Item>
            <Descriptions.Item label={isEn ? 'OS' : '操作系统'}>{info.osImage || '-'}</Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Runtime' : '容器运行时'}>{info.containerRuntimeVersion || '-'}</Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Kernel' : '内核版本'}>{info.kernelVersion || '-'}</Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Taints' : '污点 (Taints)'} span={2}>
              {taints.length === 0 ? '-' : (
                <Space wrap>
                  {taints.map((t, i) => {
                    const eff = describeTaintEffect(t.effect);
                    const tip = formatTermTooltip(eff, isEn);
                    const label = isEn
                      ? `${t.key}${t.value ? `=${t.value}` : ''}:${t.effect}`
                      : `${t.key}${t.value ? `=${t.value}` : ''} · ${formatTermLabel(eff, false)}`;
                    return (
                      <Tooltip key={i} title={tip || t.effect}>
                        <Tag color="orange">{label}</Tag>
                      </Tooltip>
                    );
                  })}
                </Space>
              )}
            </Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Labels' : '标签 (Labels)'} span={2}>
              <Flex vertical gap={8}>
                <Space wrap size={[4, 4]}>
                  {Object.entries(labels).map(([k, v]) => (
                    <Tooltip key={k} title={`${k}=${v}`}>
                      <Tag closable onClose={(e) => { e.preventDefault(); void patchLabel(k, null); }} className="mono-text k8s-ellipsis-tag">
                        {`${k}=${v}`}
                      </Tag>
                    </Tooltip>
                  ))}
                </Space>
                <Space size={6}>
                  <Input size="small" placeholder="key" value={newLabelKey} onChange={(e) => setNewLabelKey(e.target.value)} style={{ width: 170 }} />
                  <Input size="small" placeholder="value" value={newLabelVal} onChange={(e) => setNewLabelVal(e.target.value)} style={{ width: 150 }} />
                  <Button size="small" icon={<PlusOutlined />} loading={patchingLabel} disabled={!newLabelKey.trim()} onClick={() => void patchLabel(newLabelKey, newLabelVal)}>
                    {isEn ? 'Add' : '添加'}
                  </Button>
                </Space>
              </Flex>
            </Descriptions.Item>
          </Descriptions>

          <Table<Record<string, string>>
            size="small"
            rowKey="type"
            pagination={false}
            dataSource={conditions}
            scroll={{ x: 560 }}
            columns={[
              {
                title: isEn ? 'Condition' : '健康状态项',
                dataIndex: 'type',
                width: 170,
                sorter: (a, b) => compareText(a.type, b.type),
                render: (v: string) => <TermText term={describeNodeCondition(v)} isEn={isEn} />,
              },
              {
                title: isEn ? 'Status' : '状态',
                dataIndex: 'status',
                width: 100,
                sorter: (a, b) => compareText(a.status, b.status),
                render: (v: string, row: Record<string, string>) => {
                  const ok = isNodeConditionHealthy(row.type, v);
                  const text = isEn ? v : v === 'True' ? '是 (True)' : v === 'False' ? '否 (False)' : '未知';
                  return <Tag color={ok ? 'success' : v === 'Unknown' ? 'default' : 'error'}>{text}</Tag>;
                },
              },
              {
                title: isEn ? 'Reason' : '原因',
                dataIndex: 'reason',
                width: 155,
                sorter: (a, b) => compareText(a.reason, b.reason),
              },
              {
                title: isEn ? 'Message' : '详情',
                dataIndex: 'message',
                ellipsis: true,
                sorter: (a, b) => compareText(a.message, b.message),
              },
            ]}
          />

          <Table<PodSummary>
            size="small"
            rowKey={(r) => `${r.namespace}/${r.name}`}
            pagination={{ pageSize: 10 }}
            dataSource={data.pods || []}
            scroll={{ x: 640 }}
            columns={[
              {
                title: isEn ? 'Namespace' : '命名空间',
                dataIndex: 'namespace',
                width: 130,
                ellipsis: true,
                sorter: (a, b) => compareText(a.namespace, b.namespace),
              },
              {
                title: 'Pod',
                dataIndex: 'name',
                width: 240,
                ellipsis: true,
                sorter: (a, b) => compareText(a.name, b.name),
                render: (v: string, r) => <a className="mono-text" onClick={() => openPodDetail({ namespace: r.namespace, name: v })}>{v}</a>,
              },
              {
                title: isEn ? 'Status' : '状态',
                dataIndex: 'status',
                width: 120,
                sorter: (a, b) => compareText(a.status, b.status),
                render: (v: string) => <StatusTag status={v} />,
              },
              {
                title: isEn ? 'Logs' : '日志',
                width: 90,
                render: (_, r) => (
                  <Button size="small" icon={<FileTextOutlined />} onClick={() => openPodLogs({ namespace: r.namespace, name: r.name })}>
                    {isEn ? 'Logs' : '日志'}
                  </Button>
                ),
              },
            ]}
          />
        </Flex>
        </Spin>
      ) : null}
    </Drawer>
  );
};
