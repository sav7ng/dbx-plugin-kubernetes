import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Flex, Input, Space, Spin, Table, Tag, message } from 'antd';
import { CodeOutlined, FileTextOutlined, PlusOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { PodSummary } from '../types/k8s';
import { StatusTag } from './StatusTag';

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
    }
  };

  return (
    <Drawer
      width={800}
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
        <Flex vertical gap={16}>
          <Descriptions size="small" bordered column={2}>
            <Descriptions.Item label="Kubelet">{info.kubeletVersion || '-'}</Descriptions.Item>
            <Descriptions.Item label="OS">{info.osImage || '-'}</Descriptions.Item>
            <Descriptions.Item label="Runtime">{info.containerRuntimeVersion || '-'}</Descriptions.Item>
            <Descriptions.Item label="Kernel">{info.kernelVersion || '-'}</Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Taints' : '污点 Taints'} span={2}>
              {taints.length === 0 ? '-' : (
                <Space wrap>{taints.map((t, i) => <Tag key={i} color="orange">{`${t.key}${t.value ? `=${t.value}` : ''}:${t.effect}`}</Tag>)}</Space>
              )}
            </Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Labels' : '标签 Labels'} span={2}>
              <Flex vertical gap={8}>
                <Space wrap size={[4, 4]}>
                  {Object.entries(labels).map(([k, v]) => (
                    <Tag key={k} closable onClose={(e) => { e.preventDefault(); void patchLabel(k, null); }} className="mono-text">
                      {`${k}=${v}`}
                    </Tag>
                  ))}
                </Space>
                <Space size={6}>
                  <Input size="small" placeholder="key" value={newLabelKey} onChange={(e) => setNewLabelKey(e.target.value)} style={{ width: 170 }} />
                  <Input size="small" placeholder="value" value={newLabelVal} onChange={(e) => setNewLabelVal(e.target.value)} style={{ width: 150 }} />
                  <Button size="small" icon={<PlusOutlined />} disabled={!newLabelKey.trim()} onClick={() => void patchLabel(newLabelKey, newLabelVal)}>
                    {isEn ? 'Add' : '添加'}
                  </Button>
                </Space>
              </Flex>
            </Descriptions.Item>
          </Descriptions>

          <Table
            size="small"
            rowKey="type"
            pagination={false}
            dataSource={conditions}
            scroll={{ x: 560 }}
            columns={[
              { title: 'Condition', dataIndex: 'type', width: 160 },
              { title: 'Status', dataIndex: 'status', width: 90, render: (v: string) => <Tag color={v === 'True' ? 'processing' : 'default'}>{v}</Tag> },
              { title: 'Reason', dataIndex: 'reason', width: 150 },
              { title: 'Message', dataIndex: 'message', ellipsis: true },
            ]}
          />

          <Table
            size="small"
            rowKey={(r) => `${r.namespace}/${r.name}`}
            pagination={{ pageSize: 10 }}
            dataSource={data.pods || []}
            scroll={{ x: 640 }}
            columns={[
              { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
              {
                title: 'Pod',
                dataIndex: 'name',
                width: 240,
                ellipsis: true,
                render: (v: string, r) => <a className="mono-text" onClick={() => openPodDetail({ namespace: r.namespace, name: v })}>{v}</a>,
              },
              { title: isEn ? 'Status' : '状态', dataIndex: 'status', width: 120, render: (v: string) => <StatusTag status={v} /> },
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
      ) : null}
    </Drawer>
  );
};
