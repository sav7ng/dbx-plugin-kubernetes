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
import { LoadingOutlined, PlusOutlined, PushpinFilled, PushpinOutlined } from '@ant-design/icons';
import { useSearchParams } from 'react-router-dom';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { TermTag, TermText } from '../components/TermTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { EventItem, NamespaceSummary, NodeDrainResult, NodeSummary, RBACItem, ResourceQuotaSummary } from '../types/k8s';
import { formatAge, formatBytes, formatCPU } from '../utils/format';
import { describeEventReason, describeNodeRole } from '../utils/k8sTerms';
import {
  compareAge,
  compareIP,
  compareNodeResource,
  compareNumber,
  compareRatio,
  compareStringList,
  compareText,
} from '../utils/tableSort';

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
  const [creatingNs, setCreatingNs] = useState(false);
  const [cordoningNode, setCordoningNode] = useState('');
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
    setCordoningNode(name);
    try {
      await invokeRPC('k8s/nodes/cordon', { connectionId, name, unschedulable });
      message.success(unschedulable ? (isEn ? `Cordoned ${name}` : `已隔离节点 ${name}`) : (isEn ? `Uncordoned ${name}` : `已恢复调度 ${name}`));
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCordoningNode('');
    }
  };

  const handleCreateNamespace = async () => {
    const vals = await nsForm.validateFields();
    setCreatingNs(true);
    try {
      await invokeRPC('k8s/namespaces/create', { connectionId, name: vals.name });
      message.success(isEn ? `Created namespace ${vals.name}` : `已创建命名空间 ${vals.name}`);
      setCreateNsOpen(false);
      nsForm.resetFields();
      void reloadMeta();
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCreatingNs(false);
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
              <Table<NodeSummary>
                size="middle"
                rowKey="name"
                loading={loading}
                dataSource={nodes}
                scroll={{ x: 1200 }}
                pagination={{ pageSize: 20 }}
                columns={[
                  {
                    title: isEn ? 'Name' : '节点名',
                    dataIndex: 'name',
                    width: 210,
                    ellipsis: true,
                    sorter: (a, b) => compareText(a.name, b.name),
                    render: (v: string) => <a className="mono-text" onClick={() => openNodeDetail(v)}>{v}</a>,
                  },
                  {
                    title: isEn ? 'Status' : '状态',
                    width: 140,
                    sorter: (a, b) => compareText(`${a.status}${a.unschedulable ? ' Cordoned' : ''}`, `${b.status}${b.unschedulable ? ' Cordoned' : ''}`),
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
                    sorter: (a, b) => compareStringList(a.roles, b.roles),
                    render: (roles: string[]) => (roles || []).map((x) => <TermTag key={x} term={describeNodeRole(x)} isEn={isEn} />),
                  },
                  {
                    title: 'Kubelet',
                    dataIndex: 'kubeletVersion',
                    width: 110,
                    sorter: (a, b) => compareText(a.kubeletVersion, b.kubeletVersion),
                  },
                  {
                    title: isEn ? 'Internal IP' : '内网 IP',
                    dataIndex: 'internalIp',
                    width: 130,
                    sorter: (a, b) => compareIP(a.internalIp, b.internalIp),
                    render: (v: string) => <span className="mono-text">{v || '-'}</span>,
                  },
                  {
                    title: isEn ? 'CPU / Mem' : 'CPU / 内存',
                    width: 150,
                    sorter: (a, b) => compareNodeResource(a, b),
                    render: (_, r) => (
                      <span className="tabular-nums">
                        {r.metricsAvailable ? `${formatCPU(r.cpuUsageMilli)} / ${formatBytes(r.memUsageBytes)}` : `${r.cpuCapacity} / ${r.memAllocBytes > 0 ? formatBytes(r.memAllocBytes) : r.memCapacity}`}
                      </span>
                    ),
                  },
                  {
                    title: 'Pods',
                    width: 95,
                    sorter: (a, b) => compareRatio(a.podCount, a.podAllocatable || 0, b.podCount, b.podAllocatable || 0),
                    render: (_, r) => <span className="tabular-nums">{`${r.podCount}/${r.podAllocatable || '-'}`}</span>,
                  },
                  {
                    title: isEn ? 'Actions' : '操作',
                    width: 225,
                    render: (_, r) => (
                      <Space size={5}>
                        <Popconfirm
                          title={r.unschedulable ? (isEn ? 'Uncordon node?' : '确认恢复节点调度？') : (isEn ? 'Cordon node (disable scheduling)?' : '确认隔离节点（停止调度新 Pod）？')}
                          onConfirm={() => handleCordon(r.name, !r.unschedulable)}
                        >
                          <button
                            type="button"
                            disabled={cordoningNode === r.name}
                            className={`k8s-action-btn ${r.unschedulable ? 'k8s-action-btn--primary' : ''}`}
                          >
                            {cordoningNode === r.name && <LoadingOutlined />}
                            <span>{r.unschedulable ? (isEn ? 'Uncordon' : '恢复') : (isEn ? 'Cordon' : '隔离')}</span>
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
              <Table<NamespaceSummary>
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
                    sorter: (a, b) => compareText(a.name, b.name),
                    render: (v: string) => <a className="mono-text" onClick={() => setNamespace(v)}>{v}</a>,
                  },
                  {
                    title: isEn ? 'Status' : '状态',
                    dataIndex: 'status',
                    width: 120,
                    sorter: (a, b) => compareText(a.status, b.status),
                    render: (v: string) => <StatusTag status={v} />,
                  },
                  {
                    title: isEn ? 'Age' : '存活时间',
                    dataIndex: 'creationTimestamp',
                    width: 110,
                    sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
                    render: formatAge,
                  },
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
                      { value: 'Warning', label: isEn ? 'Warning' : '告警 (Warning)' },
                      { value: 'Normal', label: isEn ? 'Normal' : '常规 (Normal)' },
                    ]}
                  />
                </div>
                <Table<EventItem>
                  size="small"
                  rowKey={(r) => `${r.namespace}/${r.name}`}
                  loading={loading}
                  dataSource={events}
                  scroll={{ x: 1050 }}
                  pagination={{ pageSize: 20 }}
                  columns={[
                    {
                      title: isEn ? 'Type' : '类型',
                      dataIndex: 'type',
                      width: 90,
                      sorter: (a, b) => compareText(a.type, b.type),
                      render: (v: string) => <StatusTag status={v} />,
                    },
                    {
                      title: isEn ? 'Namespace' : '命名空间',
                      dataIndex: 'namespace',
                      width: 125,
                      ellipsis: true,
                      sorter: (a, b) => compareText(a.namespace, b.namespace),
                    },
                    {
                      title: isEn ? 'Reason' : '原因',
                      dataIndex: 'reason',
                      width: 170,
                      ellipsis: true,
                      sorter: (a, b) => compareText(a.reason, b.reason),
                      render: (v: string) => <TermText term={describeEventReason(v)} isEn={isEn} />,
                    },
                    {
                      title: isEn ? 'Object' : '关联对象',
                      width: 210,
                      ellipsis: true,
                      sorter: (a, b) => compareText(`${a.objectKind}/${a.objectName}`, `${b.objectKind}/${b.objectName}`),
                      render: (_, r) => <span className="mono-text">{`${r.objectKind}/${r.objectName}`}</span>,
                    },
                    {
                      title: isEn ? 'Message' : '详情',
                      dataIndex: 'message',
                      width: 280,
                      ellipsis: true,
                      sorter: (a, b) => compareText(a.message, b.message),
                    },
                    {
                      title: isEn ? 'Count' : '次数',
                      dataIndex: 'count',
                      width: 85,
                      sorter: (a, b) => compareNumber(a.count, b.count),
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
              </Flex>
            ),
          },
          {
            key: 'quotas',
            label: isEn ? 'Quotas' : '资源配额',
            children: (
              <Table<ResourceQuotaSummary>
                size="middle"
                rowKey={(r) => `${r.namespace}/${r.name}`}
                loading={loading}
                dataSource={quotas}
                scroll={{ x: 760 }}
                columns={[
                  {
                    title: isEn ? 'Name' : '名称',
                    dataIndex: 'name',
                    width: 200,
                    sorter: (a, b) => compareText(a.name, b.name),
                    render: (v: string) => <span className="mono-text">{v}</span>,
                  },
                  {
                    title: isEn ? 'Namespace' : '命名空间',
                    dataIndex: 'namespace',
                    width: 130,
                    sorter: (a, b) => compareText(a.namespace, b.namespace),
                  },
                  {
                    title: isEn ? 'Used / Hard' : '已用 / 上限',
                    sorter: (a, b) => compareNumber(Object.keys(a.hard || {}).length, Object.keys(b.hard || {}).length),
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
            label: isEn ? 'RBAC' : '权限控制 (RBAC)',
            children: (
              <Flex vertical gap={10}>
                <div className="k8s-filter-toolbar">
                  <Select
                    size="small"
                    value={rbacKind}
                    onChange={setRbacKind}
                    style={{ width: 240 }}
                    options={[
                      { value: 'ServiceAccount', label: isEn ? 'ServiceAccounts' : '服务账号 (ServiceAccount)' },
                      { value: 'Role', label: isEn ? 'Roles' : '命名空间角色 (Role)' },
                      { value: 'RoleBinding', label: isEn ? 'RoleBindings' : '角色绑定 (RoleBinding)' },
                      { value: 'ClusterRole', label: isEn ? 'ClusterRoles' : '集群角色 (ClusterRole)' },
                      { value: 'ClusterRoleBinding', label: isEn ? 'ClusterRoleBindings' : '集群角色绑定 (ClusterRoleBinding)' },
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
                    {
                      title: isEn ? 'Name' : '名称',
                      dataIndex: 'name',
                      width: 240,
                      ellipsis: true,
                      sorter: (a, b) => compareText(a.name, b.name),
                      render: (v: string) => <span className="mono-text">{v}</span>,
                    },
                    {
                      title: isEn ? 'Namespace' : '命名空间',
                      dataIndex: 'namespace',
                      width: 130,
                      sorter: (a, b) => compareText(a.namespace, b.namespace),
                      render: (v?: string) => v || '-',
                    },
                    {
                      title: isEn ? 'RoleRef / Count' : '关联角色 / 规则数',
                      width: 220,
                      sorter: (a, b) => compareText(a.roleRef || '', b.roleRef || '') || compareNumber(a.ruleCount, b.ruleCount),
                      render: (_, r) => r.roleRef ? <Tag className="mono-text">{r.roleRef}</Tag> : (r.ruleCount ? (isEn ? `${r.ruleCount} rules` : `${r.ruleCount} 条规则`) : '-'),
                    },
                    {
                      title: isEn ? 'Age' : '存活',
                      dataIndex: 'creationTimestamp',
                      width: 90,
                      sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
                      render: formatAge,
                    },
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
        confirmLoading={creatingNs}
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
