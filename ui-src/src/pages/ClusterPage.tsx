import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  message,
} from 'antd';
import { PlusOutlined, PushpinFilled, PushpinOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { EventItem, NamespaceSummary, NodeDrainResult, NodeSummary, RBACItem, ResourceQuotaSummary } from '../types/k8s';
import { formatAge, formatBytes, formatCPU } from '../utils/format';

export const ClusterPage: React.FC = () => {
  const {
    connectionId,
    namespace,
    setNamespace,
    refreshTick,
    locale,
    openNodeDetail,
    openYaml,
    isPinned,
    togglePin,
    reloadMeta,
  } = useWorkbench();
  const isEn = locale === 'en';
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'nodes';

  const [nodes, setNodes] = useState<NodeSummary[]>([]);
  const [namespaces, setNamespaces] = useState<NamespaceSummary[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [quotas, setQuotas] = useState<ResourceQuotaSummary[]>([]);
  const [rbacItems, setRbacItems] = useState<RBACItem[]>([]);
  const [rbacKind, setRbacKind] = useState('ServiceAccount');
  const [eventFilter, setEventFilter] = useState<'all' | 'Warning' | 'Normal'>('all');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [createNsOpen, setCreateNsOpen] = useState(false);
  const [nsForm] = Form.useForm();

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      if (activeTab === 'nodes') {
        const res = await invokeRPC<{ items: NodeSummary[] }>('k8s/nodes/list', { connectionId });
        setNodes(res.items || []);
      } else if (activeTab === 'namespaces') {
        const res = await invokeRPC<{ items: NamespaceSummary[] }>('k8s/namespaces/list', { connectionId });
        setNamespaces(res.items || []);
      } else if (activeTab === 'quotas') {
        const res = await invokeRPC<{ items: ResourceQuotaSummary[] }>('k8s/quotas/list', { connectionId, namespace });
        setQuotas(res.items || []);
      } else if (activeTab === 'rbac') {
        const res = await invokeRPC<{ items: RBACItem[] }>('k8s/rbac/list', { connectionId, kind: rbacKind, namespace });
        setRbacItems(res.items || []);
      } else {
        const res = await invokeRPC<{ items: EventItem[] }>('k8s/events/list', {
          connectionId,
          namespace,
          eventType: eventFilter === 'all' ? '' : eventFilter,
          limit: 200,
        });
        setEvents(res.items || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, activeTab, namespace, eventFilter, rbacKind]);

  const confirmDrain = (nodeName: string) => {
    Modal.confirm({
      title: isEn ? `Drain Node ${nodeName}?` : `确认安全驱逐节点 ${nodeName}？`,
      content: isEn
        ? 'Marks the node unschedulable and evicts eligible pods via policy/v1 Eviction (DaemonSets/mirror pods are skipped).'
        : '将隔离该节点并通过 policy/v1 Eviction 驱逐可迁移 Pod（自动跳过 DaemonSet、镜像 Pod 与已结束 Pod）。',
      okText: isEn ? 'Drain' : '确认驱逐',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const res = await invokeRPC<NodeDrainResult>('k8s/nodes/drain', { connectionId, name: nodeName });
          message.success(
            isEn
              ? `Drained ${nodeName}: evicted ${res.evicted.length}, skipped ${res.skipped.length}`
              : `驱逐完成 ${nodeName}：已驱逐 ${res.evicted.length}，跳过 ${res.skipped.length}${res.errors?.length ? `，失败 ${res.errors.length}` : ''}`,
          );
          void load();
        } catch (err) {
          message.error(err instanceof Error ? err.message : String(err));
        }
      },
    });
  };

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const handleCordon = async (name: string, unschedulable: boolean) => {
    try {
      await invokeRPC('k8s/nodes/cordon', { connectionId, name, unschedulable });
      message.success(unschedulable ? (isEn ? `Cordoned ${name}` : `已隔离节点 ${name}`) : (isEn ? `Uncordoned ${name}` : `已恢复调度 ${name}`));
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateNamespace = async () => {
    const vals = await nsForm.validateFields();
    try {
      await invokeRPC('k8s/namespaces/create', { connectionId, name: vals.name });
      message.success(isEn ? `Created namespace ${vals.name}` : `已创建命名空间 ${vals.name}`);
      setCreateNsOpen(false);
      nsForm.resetFields();
      void reloadMeta();
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Cluster Resources' : '集群资源'}
        subtitle={isEn ? 'Inspect nodes, namespaces, and cluster events.' : '管理节点调度状态、命名空间与集群事件。'}
        extra={
          activeTab === 'namespaces' && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateNsOpen(true)}>
              {isEn ? 'New Namespace' : '新建命名空间'}
            </Button>
          )
        }
      />
      {error && <Alert type="error" showIcon message={error} />}

      <Tabs
        className="k8s-view-tabs"
        activeKey={activeTab}
        onChange={(k) => setSearchParams({ tab: k })}
        items={[
          {
            key: 'nodes',
            label: isEn ? 'Nodes' : '节点',
            children: (
              <Table
                size="middle"
                rowKey="name"
                loading={loading}
                dataSource={nodes}
                scroll={{ x: 1020 }}
                pagination={{ pageSize: 20 }}
                columns={[
                  {
                    title: isEn ? 'Name' : '节点名',
                    dataIndex: 'name',
                    width: 210,
                    ellipsis: true,
                    render: (v: string) => <a className="mono-text" onClick={() => openNodeDetail(v)}>{v}</a>,
                  },
                  {
                    title: isEn ? 'Status' : '状态',
                    width: 140,
                    render: (_, r) => (
                      <Space size={4}>
                        <StatusTag status={r.status} />
                        {r.unschedulable && <StatusTag status="Cordoned" />}
                      </Space>
                    ),
                  },
                  {
                    title: isEn ? 'Roles' : '角色',
                    dataIndex: 'roles',
                    width: 140,
                    render: (roles: string[]) => (roles || []).map((x) => <Tag key={x}>{x}</Tag>),
                  },
                  { title: 'Kubelet', dataIndex: 'kubeletVersion', width: 110 },
                  { title: 'Internal IP', dataIndex: 'internalIp', width: 130, render: (v: string) => <span className="mono-text">{v || '-'}</span> },
                  {
                    title: 'CPU / Mem',
                    width: 150,
                    render: (_, r) => (
                      <span className="tabular-nums">
                        {r.metricsAvailable ? `${formatCPU(r.cpuUsageMilli)} / ${formatBytes(r.memUsageBytes)}` : `${r.cpuCapacity} / ${r.memCapacity}`}
                      </span>
                    ),
                  },
                  { title: 'Pods', width: 80, render: (_, r) => <span className="tabular-nums">{`${r.podCount}/${r.podAllocatable || '-'}`}</span> },
                  {
                    title: isEn ? 'Actions' : '操作',
                    width: 225,
                    render: (_, r) => (
                      <Space size={5}>
                        <Popconfirm
                          title={r.unschedulable ? (isEn ? 'Uncordon node?' : '确认恢复节点调度？') : (isEn ? 'Cordon node (disable scheduling)?' : '确认隔离节点（停止调度新 Pod）？')}
                          onConfirm={() => void handleCordon(r.name, !r.unschedulable)}
                        >
                          <button type="button" className={`k8s-action-btn ${r.unschedulable ? 'k8s-action-btn--primary' : ''}`}>
                            {r.unschedulable ? (isEn ? 'Uncordon' : '恢复') : (isEn ? 'Cordon' : '隔离')}
                          </button>
                        </Popconfirm>
                        <button type="button" className="k8s-action-btn k8s-action-btn--danger" onClick={() => confirmDrain(r.name)}>
                          {isEn ? 'Drain' : '驱逐'}
                        </button>
                        <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Node', name: r.name })}>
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
            key: 'namespaces',
            label: isEn ? 'Namespaces' : '命名空间',
            children: (
              <Table
                size="middle"
                rowKey="name"
                loading={loading}
                dataSource={namespaces}
                scroll={{ x: 640 }}
                pagination={{ pageSize: 20 }}
                columns={[
                  {
                    title: isEn ? 'Name' : '名称',
                    dataIndex: 'name',
                    width: 240,
                    render: (v: string) => <a className="mono-text" onClick={() => setNamespace(v)}>{v}</a>,
                  },
                  { title: isEn ? 'Status' : '状态', dataIndex: 'status', width: 120, render: (v: string) => <StatusTag status={v} /> },
                  { title: isEn ? 'Age' : '存活时间', dataIndex: 'creationTimestamp', width: 110, render: formatAge },
                  {
                    title: isEn ? 'Actions' : '操作',
                    width: 170,
                    render: (_, r) => {
                      const pinned = isPinned('namespace', r.name);
                      return (
                        <Space size={6}>
                          <Tooltip title={pinned ? (isEn ? 'Unpin' : '取消置顶') : (isEn ? 'Pin to sidebar' : '置顶到侧栏')}>
                            <button
                              type="button"
                              className="k8s-action-btn"
                              onClick={() => togglePin({ kind: 'namespace', key: r.name, label: r.name })}
                            >
                              {pinned ? <PushpinFilled style={{ color: '#0891b2' }} /> : <PushpinOutlined />}
                            </button>
                          </Tooltip>
                          <button type="button" className="k8s-action-btn" onClick={() => setNamespace(r.name)}>
                            {isEn ? 'Switch' : '切换'}
                          </button>
                          <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Namespace', name: r.name })}>
                            YAML
                          </button>
                        </Space>
                      );
                    },
                  },
                ]}
              />
            ),
          },
          {
            key: 'events',
            label: isEn ? 'Events' : '事件',
            children: (
              <Flex vertical gap={10}>
                <div className="k8s-filter-toolbar">
                  <Segmented
                    size="small"
                    value={eventFilter}
                    onChange={(v) => setEventFilter(v as 'all' | 'Warning' | 'Normal')}
                    options={[
                      { value: 'all', label: isEn ? 'All' : '全部' },
                      { value: 'Warning', label: 'Warning' },
                      { value: 'Normal', label: 'Normal' },
                    ]}
                  />
                </div>
                <Table
                  size="small"
                  rowKey={(r) => `${r.namespace}/${r.name}`}
                  loading={loading}
                  dataSource={events}
                  scroll={{ x: 920 }}
                  pagination={{ pageSize: 20 }}
                  columns={[
                    { title: isEn ? 'Type' : '类型', dataIndex: 'type', width: 90, render: (v: string) => <StatusTag status={v} /> },
                    { title: 'Namespace', dataIndex: 'namespace', width: 120, ellipsis: true },
                    { title: isEn ? 'Reason' : '原因', dataIndex: 'reason', width: 140 },
                    {
                      title: isEn ? 'Object' : '关联对象',
                      width: 210,
                      ellipsis: true,
                      render: (_, r) => <span className="mono-text">{`${r.objectKind}/${r.objectName}`}</span>,
                    },
                    { title: isEn ? 'Message' : '详情', dataIndex: 'message', width: 280, ellipsis: true },
                    { title: isEn ? 'Count' : '次数', dataIndex: 'count', width: 65 },
                    { title: isEn ? 'Age' : '时间', dataIndex: 'lastTimestamp', width: 75, render: formatAge },
                  ]}
                />
              </Flex>
            ),
          },
          {
            key: 'quotas',
            label: 'Quotas',
            children: (
              <Table<ResourceQuotaSummary>
                size="middle"
                rowKey={(r) => `${r.namespace}/${r.name}`}
                loading={loading}
                dataSource={quotas}
                scroll={{ x: 760 }}
                columns={[
                  { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 200, render: (v: string) => <span className="mono-text">{v}</span> },
                  { title: 'Namespace', dataIndex: 'namespace', width: 130 },
                  {
                    title: 'Used / Hard',
                    render: (_, r) => (
                      <Space wrap size={[4, 4]}>
                        {Object.entries(r.hard || {}).map(([k, h]) => (
                          <Tag key={k} className="mono-text">{`${k}: ${r.used?.[k] || '0'} / ${h}`}</Tag>
                        ))}
                      </Space>
                    ),
                  },
                  {
                    title: 'YAML',
                    width: 80,
                    render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'ResourceQuota', namespace: r.namespace, name: r.name })}>YAML</button>,
                  },
                ]}
              />
            ),
          },
          {
            key: 'rbac',
            label: 'RBAC',
            children: (
              <Flex vertical gap={10}>
                <div className="k8s-filter-toolbar">
                  <Select
                    size="small"
                    value={rbacKind}
                    onChange={setRbacKind}
                    style={{ width: 200 }}
                    options={[
                      { value: 'ServiceAccount', label: 'ServiceAccounts' },
                      { value: 'Role', label: 'Roles' },
                      { value: 'RoleBinding', label: 'RoleBindings' },
                      { value: 'ClusterRole', label: 'ClusterRoles' },
                      { value: 'ClusterRoleBinding', label: 'ClusterRoleBindings' },
                    ]}
                  />
                </div>
                <Table<RBACItem>
                  size="small"
                  rowKey={(r) => `${r.kind}/${r.namespace || ''}/${r.name}`}
                  loading={loading}
                  dataSource={rbacItems}
                  scroll={{ x: 760 }}
                  pagination={{ pageSize: 20 }}
                  columns={[
                    { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 240, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
                    { title: 'Namespace', dataIndex: 'namespace', width: 130, render: (v?: string) => v || '-' },
                    { title: 'RoleRef / Count', width: 220, render: (_, r) => r.roleRef ? <Tag className="mono-text">{r.roleRef}</Tag> : (r.ruleCount ? `${r.ruleCount} rules` : '-') },
                    { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 80, render: formatAge },
                    {
                      title: 'YAML',
                      width: 80,
                      render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: r.kind, namespace: r.namespace, name: r.name })}>YAML</button>,
                    },
                  ]}
                />
              </Flex>
            ),
          },
        ]}
      />

      <Modal
        open={createNsOpen}
        title={isEn ? 'Create Namespace' : '新建命名空间'}
        onCancel={() => setCreateNsOpen(false)}
        onOk={() => void handleCreateNamespace()}
      >
        <Form form={nsForm} layout="vertical">
          <Form.Item
            name="name"
            label={isEn ? 'Namespace Name' : '命名空间名称'}
            rules={[{ required: true, pattern: /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/, message: isEn ? 'DNS-1123 label required' : '仅支持小写字母、数字与短横线' }]}
          >
            <Input placeholder="e.g. staging" />
          </Form.Item>
        </Form>
      </Modal>
    </Flex>
  );
};
