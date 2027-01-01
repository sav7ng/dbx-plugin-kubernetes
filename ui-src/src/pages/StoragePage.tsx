import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Flex, Space, Table, Tabs, Tag } from 'antd';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { TermTag } from '../components/TermTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { PVCSummary, PVSummary, StorageClassSummary } from '../types/k8s';
import { formatAge } from '../utils/format';
import { describeAccessMode, describeBindingMode, describeReclaimPolicy } from '../utils/k8sTerms';
import { compareAge, compareK8sQuantity, compareStringList, compareText } from '../utils/tableSort';

export const StoragePage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml } = useWorkbench();
  const isEn = locale === 'en';
  const [kind, setKind] = useState<'pvc' | 'pv' | 'storageclass'>('pvc');
  const [rows, setRows] = useState<Array<any>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seqRef = useRef(0);

  const load = useCallback(async () => {
    if (!connectionId) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<{ items: Array<any> }>('k8s/storage/list', { connectionId, kind, namespace });
      if (seq !== seqRef.current) return;
      setRows(res.items || []);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, [connectionId, kind, namespace]);

  useEffect(() => {
    setRows([]);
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
          { key: 'pvc', label: isEn ? 'PVCs' : '存储声明 (PVC)' },
          { key: 'pv', label: isEn ? 'PVs' : '持久卷 (PV)' },
          { key: 'storageclass', label: isEn ? 'StorageClasses' : '存储类 (StorageClass)' },
        ]}
      />

      {kind === 'pvc' && (
        <Table<PVCSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={rows}
          scroll={{ x: 1030 }}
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
              title: isEn ? 'Status' : '状态',
              dataIndex: 'status',
              width: 105,
              sorter: (a, b) => compareText(a.status, b.status),
              render: (v: string) => <StatusTag status={v} />,
            },
            {
              title: isEn ? 'Capacity' : '容量',
              dataIndex: 'capacity',
              width: 110,
              sorter: (a, b) => compareK8sQuantity(a.capacity, b.capacity),
            },
            {
              title: isEn ? 'Access Modes' : '访问模式',
              dataIndex: 'accessModes',
              width: 195,
              sorter: (a, b) => compareStringList(a.accessModes, b.accessModes),
              render: (m: string[]) => (
                <Space wrap size={[4, 4]}>
                  {(m || []).map((mode) => (
                    <TermTag key={mode} term={describeAccessMode(mode)} isEn={isEn} style={{ margin: 0 }} />
                  ))}
                  {(!m || m.length === 0) && '-'}
                </Space>
              ),
            },
            {
              title: isEn ? 'StorageClass' : '存储类',
              dataIndex: 'storageClass',
              width: 135,
              ellipsis: true,
              sorter: (a, b) => compareText(a.storageClass, b.storageClass),
            },
            {
              title: isEn ? 'Age' : '存活',
              dataIndex: 'creationTimestamp',
              width: 85,
              sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
              render: formatAge,
            },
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
          scroll={{ x: 960 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 220,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string) => <span className="mono-text">{v}</span>,
            },
            {
              title: isEn ? 'Status' : '状态',
              dataIndex: 'status',
              width: 105,
              sorter: (a, b) => compareText(a.status, b.status),
              render: (v: string) => <StatusTag status={v} />,
            },
            {
              title: isEn ? 'Capacity' : '容量',
              dataIndex: 'capacity',
              width: 110,
              sorter: (a, b) => compareK8sQuantity(a.capacity, b.capacity),
            },
            {
              title: isEn ? 'Reclaim Policy' : '回收策略',
              dataIndex: 'reclaimPolicy',
              width: 135,
              sorter: (a, b) => compareText(a.reclaimPolicy, b.reclaimPolicy),
              render: (v: string) => v ? <TermTag term={describeReclaimPolicy(v)} isEn={isEn} /> : '-',
            },
            {
              title: isEn ? 'Claim' : '绑定声明',
              dataIndex: 'claimRef',
              width: 190,
              ellipsis: true,
              sorter: (a, b) => compareText(a.claimRef, b.claimRef),
            },
            {
              title: isEn ? 'StorageClass' : '存储类',
              dataIndex: 'storageClass',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.storageClass, b.storageClass),
            },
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
          scroll={{ x: 860 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 220,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string, r) => (
                <span className="mono-text">
                  {v} {r.isDefault && <Tag color="cyan">{isEn ? 'default' : '默认'}</Tag>}
                </span>
              ),
            },
            {
              title: isEn ? 'Provisioner' : '卷制备器',
              dataIndex: 'provisioner',
              width: 230,
              ellipsis: true,
              sorter: (a, b) => compareText(a.provisioner, b.provisioner),
            },
            {
              title: isEn ? 'Reclaim' : '回收策略',
              dataIndex: 'reclaimPolicy',
              width: 120,
              sorter: (a, b) => compareText(a.reclaimPolicy, b.reclaimPolicy),
              render: (v: string) => v ? <TermTag term={describeReclaimPolicy(v)} isEn={isEn} /> : '-',
            },
            {
              title: isEn ? 'Binding Mode' : '绑定模式',
              dataIndex: 'volumeBindingMode',
              width: 180,
              sorter: (a, b) => compareText(a.volumeBindingMode, b.volumeBindingMode),
              render: (v: string) => v ? <TermTag term={describeBindingMode(v)} isEn={isEn} /> : '-',
            },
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
