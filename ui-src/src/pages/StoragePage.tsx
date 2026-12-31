import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Flex, Table, Tabs, Tag } from 'antd';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { PVCSummary, PVSummary, StorageClassSummary } from '../types/k8s';
import { formatAge } from '../utils/format';

export const StoragePage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml } = useWorkbench();
  const isEn = locale === 'en';
  const [kind, setKind] = useState<'pvc' | 'pv' | 'storageclass'>('pvc');
  const [rows, setRows] = useState<Array<any>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<{ items: Array<any> }>('k8s/storage/list', { connectionId, kind, namespace });
      setRows(res.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, kind, namespace]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Storage' : '存储资源'}
        subtitle={isEn ? 'Inspect PersistentVolumeClaims, PersistentVolumes, and StorageClasses.' : '查看 PVC、PV 与 StorageClass 存储状态。'}
      />
      {error && <Alert type="error" showIcon message={error} />}

      <Tabs
        className="k8s-view-tabs"
        activeKey={kind}
        onChange={(k) => setKind(k as 'pvc' | 'pv' | 'storageclass')}
        items={[
          { key: 'pvc', label: 'PVCs' },
          { key: 'pv', label: 'PVs' },
          { key: 'storageclass', label: 'StorageClasses' },
        ]}
      />

      {kind === 'pvc' && (
        <Table<PVCSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={rows}
          scroll={{ x: 920 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 200, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
            { title: isEn ? 'Status' : '状态', dataIndex: 'status', width: 100, render: (v: string) => <StatusTag status={v} /> },
            { title: 'Capacity', dataIndex: 'capacity', width: 95 },
            { title: 'Access Modes', dataIndex: 'accessModes', width: 150, render: (m: string[]) => (m || []).join(', ') },
            { title: 'StorageClass', dataIndex: 'storageClass', width: 130, ellipsis: true },
            { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 70, render: formatAge },
            {
              title: isEn ? 'Actions' : '操作',
              width: 80,
              render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'PersistentVolumeClaim', namespace: r.namespace, name: r.name })}>YAML</button>,
            },
          ]}
        />
      )}

      {kind === 'pv' && (
        <Table<PVSummary>
          size="middle"
          rowKey="name"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 900 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 220, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: isEn ? 'Status' : '状态', dataIndex: 'status', width: 100, render: (v: string) => <StatusTag status={v} /> },
            { title: 'Capacity', dataIndex: 'capacity', width: 95 },
            { title: 'Reclaim Policy', dataIndex: 'reclaimPolicy', width: 120 },
            { title: 'Claim', dataIndex: 'claimRef', width: 190, ellipsis: true },
            { title: 'StorageClass', dataIndex: 'storageClass', width: 120, ellipsis: true },
            {
              title: isEn ? 'Actions' : '操作',
              width: 80,
              render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'PersistentVolume', name: r.name })}>YAML</button>,
            },
          ]}
        />
      )}

      {kind === 'storageclass' && (
        <Table<StorageClassSummary>
          size="middle"
          rowKey="name"
          loading={loading}
          dataSource={rows}
          scroll={{ x: 820 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 220,
              render: (v: string, r) => (
                <span className="mono-text">
                  {v} {r.isDefault && <Tag color="cyan">default</Tag>}
                </span>
              ),
            },
            { title: 'Provisioner', dataIndex: 'provisioner', width: 230, ellipsis: true },
            { title: 'Reclaim', dataIndex: 'reclaimPolicy', width: 100 },
            { title: 'Binding Mode', dataIndex: 'volumeBindingMode', width: 170 },
            {
              title: isEn ? 'Actions' : '操作',
              width: 80,
              render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'StorageClass', name: r.name })}>YAML</button>,
            },
          ]}
        />
      )}
    </Flex>
  );
};
