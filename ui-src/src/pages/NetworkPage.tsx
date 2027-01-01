import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Drawer, Flex, Input, Select, Space, Table, Tabs, Tag, message } from 'antd';
import { CopyOutlined, LoadingOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { copyText, invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { TermTag } from '../components/TermTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { EndpointAddressItem, EndpointsDetail, IngressSummary, NetworkPolicySummary, PortForwardInfo, ServiceSummary } from '../types/k8s';
import { formatAge, formatBytes } from '../utils/format';
import { describePolicyType, describeServiceType } from '../utils/k8sTerms';
import { compareAge, compareBoolean, compareIP, compareNumber, compareStringList, compareText } from '../utils/tableSort';
import { parseServicePort } from '../utils/workloadLayers';

export const NetworkPage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml, openPortForward, openCreateResource } = useWorkbench();
  const isEn = locale === 'en';
  const [tab, setTab] = useState<'services' | 'ingresses' | 'policies' | 'forwards'>('services');
  const [keyword, setKeyword] = useState('');
  const [serviceTypeFilter, setServiceTypeFilter] = useState('all');
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [ingresses, setIngresses] = useState<IngressSummary[]>([]);
  const [policies, setPolicies] = useState<NetworkPolicySummary[]>([]);
  const [forwards, setForwards] = useState<PortForwardInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [epTarget, setEpTarget] = useState<ServiceSummary | null>(null);
  const [epDetail, setEpDetail] = useState<EndpointsDetail | null>(null);
  const [epLoading, setEpLoading] = useState(false);
  const [stoppingForwardId, setStoppingForwardId] = useState('');

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      if (tab === 'services') {
        const res = await invokeRPC<{ items: ServiceSummary[] }>('k8s/services/list', { connectionId, namespace, keyword });
        setServices(res.items || []);
      } else if (tab === 'ingresses') {
        const res = await invokeRPC<{ items: IngressSummary[] }>('k8s/ingresses/list', { connectionId, namespace, keyword });
        setIngresses(res.items || []);
      } else if (tab === 'policies') {
        const res = await invokeRPC<{ items: NetworkPolicySummary[] }>('k8s/networkpolicies/list', { connectionId, namespace, keyword });
        setPolicies(res.items || []);
      } else {
        const res = await invokeRPC<{ items: PortForwardInfo[] }>('k8s/portforward/list', { connectionId });
        setForwards(res.items || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, tab, namespace, keyword]);

  const stopForward = async (id: string) => {
    setStoppingForwardId(id);
    try {
      await invokeRPC('k8s/portforward/stop', { connectionId, id });
      message.success(isEn ? 'Port-forward stopped' : '已停止端口转发');
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setStoppingForwardId('');
    }
  };

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const openEndpoints = async (svc: ServiceSummary) => {
    setEpTarget(svc);
    setEpDetail(null);
    setEpLoading(true);
    try {
      const res = await invokeRPC<EndpointsDetail>('k8s/services/endpoints', {
        connectionId,
        namespace: svc.namespace,
        name: svc.name,
      });
      setEpDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEpLoading(false);
    }
  };

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Services & Ingress' : '服务与路由'}
        subtitle={isEn ? 'Inspect Service endpoints readiness and Ingress routing rules.' : '查看 Service 端点就绪状态与 Ingress 路由规则。'}
      />
      {error && <Alert type="error" showIcon message={error} />}

      <Tabs
        className="k8s-view-tabs"
        activeKey={tab}
        onChange={(k) => setTab(k as 'services' | 'ingresses' | 'policies' | 'forwards')}
        items={[
          { key: 'services', label: isEn ? 'Services' : '服务 (Services)' },
          { key: 'ingresses', label: isEn ? 'Ingresses' : '路由 (Ingresses)' },
          { key: 'policies', label: isEn ? 'NetworkPolicies' : '网络策略' },
          { key: 'forwards', label: isEn ? 'Port Forwards' : '端口转发' },
        ]}
      />

      {tab !== 'forwards' && (
        <div className="k8s-filter-toolbar">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder={isEn ? 'Filter...' : '按名称或域名搜索...'}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 260 }}
          />
          {tab === 'services' && (
            <Select
              value={serviceTypeFilter}
              onChange={setServiceTypeFilter}
              style={{ width: 200 }}
              options={[
                { value: 'all', label: isEn ? 'All Types' : '全部类型' },
                { value: 'ClusterIP', label: isEn ? 'ClusterIP' : '集群内网 (ClusterIP)' },
                { value: 'NodePort', label: isEn ? 'NodePort' : '节点端口 (NodePort)' },
                { value: 'LoadBalancer', label: isEn ? 'LoadBalancer' : '负载均衡 (LoadBalancer)' },
                { value: 'ExternalName', label: isEn ? 'ExternalName' : '外部域名 (ExternalName)' },
                { value: 'Headless', label: isEn ? 'Headless' : '无头服务 (Headless)' },
              ]}
            />
          )}
          <Button style={{ marginLeft: 'auto' }} icon={<PlusOutlined />} onClick={openCreateResource}>
            {isEn ? 'Create YAML' : 'YAML 新建'}
          </Button>
        </div>
      )}

      {tab === 'services' ? (
        <Table<ServiceSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={services.filter((svc) => {
            if (serviceTypeFilter === 'all') return true;
            if (serviceTypeFilter === 'Headless') return svc.clusterIp === 'None';
            return svc.type === serviceTypeFilter;
          })}
          scroll={{ x: 1180 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 210,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string, r) => <a className="mono-text" onClick={() => void openEndpoints(r)}>{v}</a>,
            },
            {
              title: isEn ? 'Namespace' : '命名空间',
              dataIndex: 'namespace',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.namespace, b.namespace),
            },
            {
              title: isEn ? 'Type' : '类型',
              dataIndex: 'type',
              width: 125,
              sorter: (a, b) => compareText(a.clusterIp === 'None' ? 'Headless' : a.type, b.clusterIp === 'None' ? 'Headless' : b.type),
              render: (v: string, r) => <TermTag term={describeServiceType(r.clusterIp === 'None' ? 'Headless' : v)} isEn={isEn} />,
            },
            {
              title: isEn ? 'Cluster IP' : '集群 IP',
              dataIndex: 'clusterIp',
              width: 130,
              sorter: (a, b) => compareIP(a.clusterIp, b.clusterIp),
              render: (v: string) => <span className="mono-text">{v || '-'}</span>,
            },
            {
              title: isEn ? 'Ports' : '端口',
              dataIndex: 'ports',
              width: 230,
              sorter: (a, b) => compareStringList(a.ports, b.ports),
              render: (p: string[], r) => (
                <Space wrap size={[6, 4]}>
                  {(p || []).map((raw) => {
                    const parsed = parseServicePort(raw);
                    return (
                      <span key={raw} className="k8s-port-pill mono-text">
                        <span className="k8s-port-pill-port">{parsed.port}</span>
                        {parsed.nodePort && <span className="k8s-port-pill-node">{parsed.nodePort}</span>}
                        <span className="k8s-port-pill-proto">{parsed.protocol}</span>
                        {r.readyEndpoints > 0 && <span className="k8s-port-pill-ready" title={`${r.readyEndpoints} ready`} />}
                      </span>
                    );
                  })}
                  {(!p || p.length === 0) && '-'}
                </Space>
              ),
            },
            {
              title: isEn ? 'Endpoints' : '后端端点',
              width: 125,
              sorter: (a, b) => compareNumber(a.readyEndpoints, b.readyEndpoints) || compareNumber(a.notReadyEndpoints, b.notReadyEndpoints),
              render: (_, r) => (
                <Space size={4}>
                  <Tag color={r.readyEndpoints > 0 ? 'success' : 'default'}>{isEn ? `${r.readyEndpoints} ready` : `${r.readyEndpoints} 就绪`}</Tag>
                  {r.notReadyEndpoints > 0 && <Tag color="warning">{isEn ? `${r.notReadyEndpoints} not ready` : `${r.notReadyEndpoints} 未就绪`}</Tag>}
                </Space>
              ),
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
              width: 150,
              render: (_, r) => (
                <Space size={4}>
                  <button
                    type="button"
                    className="k8s-action-btn k8s-action-btn--primary"
                    onClick={() => {
                      const p = Number(r.ports?.[0]?.split(/[:/]/)[0]) || 80;
                      openPortForward({ namespace: r.namespace, serviceName: r.name, defaultPort: p });
                    }}
                  >
                    {isEn ? 'Forward' : '转发'}
                  </button>
                  <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Service', namespace: r.namespace, name: r.name })}>YAML</button>
                </Space>
              ),
            },
          ]}
        />
      ) : tab === 'ingresses' ? (
        <Table<IngressSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={ingresses}
          scroll={{ x: 1020 }}
          pagination={{ pageSize: 20 }}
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
              title: isEn ? 'Class' : '网关类',
              dataIndex: 'ingressClass',
              width: 110,
              sorter: (a, b) => compareText(a.ingressClass, b.ingressClass),
              render: (v: string) => v || '-',
            },
            {
              title: isEn ? 'Hosts' : '域名',
              dataIndex: 'hosts',
              width: 220,
              ellipsis: true,
              sorter: (a, b) => compareStringList(a.hosts, b.hosts),
              render: (h: string[]) => (h || []).join(', ') || '*',
            },
            {
              title: isEn ? 'TLS' : 'HTTPS',
              dataIndex: 'tls',
              width: 85,
              sorter: (a, b) => compareBoolean(a.tls, b.tls),
              render: (v: boolean) => (v ? <Tag color="success">{isEn ? 'TLS' : '已启用'}</Tag> : '-'),
            },
            {
              title: isEn ? 'Rules' : '规则数',
              width: 95,
              sorter: (a, b) => compareNumber(a.rules?.length ?? 0, b.rules?.length ?? 0),
              render: (_, r) => r.rules?.length || 0,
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
              width: 85,
              render: (_, r) => (
                <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Ingress', namespace: r.namespace, name: r.name })}>YAML</button>
              ),
            },
          ]}
        />
      ) : tab === 'policies' ? (
        <Table<NetworkPolicySummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={policies}
          scroll={{ x: 870 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 210,
              ellipsis: true,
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
              title: isEn ? 'Pod Selector' : 'Pod 选择器',
              dataIndex: 'podSelector',
              width: 200,
              ellipsis: true,
              sorter: (a, b) => compareText(a.podSelector, b.podSelector),
              render: (v: string) => <span className="mono-text">{v}</span>,
            },
            {
              title: isEn ? 'Types' : '方向类型',
              dataIndex: 'policyTypes',
              width: 155,
              sorter: (a, b) => compareStringList(a.policyTypes, b.policyTypes),
              render: (pts: string[]) => (pts || []).map((t) => <TermTag key={t} term={describePolicyType(t)} isEn={isEn} />),
            },
            {
              title: isEn ? 'In / Out' : '入站 / 出站规则',
              width: 105,
              sorter: (a, b) => compareNumber(a.ingressRules + a.egressRules, b.ingressRules + b.egressRules) || compareNumber(a.ingressRules, b.ingressRules),
              render: (_, r) => <span className="tabular-nums">{`${r.ingressRules} / ${r.egressRules}`}</span>,
            },
            {
              title: 'YAML',
              width: 80,
              render: (_, r) => <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'NetworkPolicy', namespace: r.namespace, name: r.name })}>YAML</button>,
            },
          ]}
        />
      ) : (
        <Table<PortForwardInfo>
          size="middle"
          rowKey="id"
          loading={loading}
          dataSource={forwards}
          scroll={{ x: 890 }}
          pagination={false}
          columns={[
            {
              title: isEn ? 'Local Address' : '本地地址',
              dataIndex: 'localAddress',
              width: 190,
              sorter: (a, b) => compareNumber(a.localPort, b.localPort) || compareText(a.localAddress, b.localAddress),
              render: (v: string) => (
                <Space size={6}>
                  <span className="mono-text">{v}</span>
                  <button type="button" className="k8s-action-btn" onClick={() => void copyText(`http://${v}`).then((ok) => ok && message.success(isEn ? 'Copied' : '已复制'))}>
                    <CopyOutlined />
                  </button>
                </Space>
              ),
            },
            {
              title: isEn ? 'Target' : '目标',
              width: 240,
              ellipsis: true,
              sorter: (a, b) => compareText(`${a.namespace}/${a.pod}:${a.remotePort}`, `${b.namespace}/${b.pod}:${b.remotePort}`),
              render: (_, r) => <span className="mono-text">{`${r.namespace}/${r.pod}:${r.remotePort}`}</span>,
            },
            {
              title: isEn ? 'Conns' : '活跃连接',
              dataIndex: 'activeConnections',
              width: 105,
              sorter: (a, b) => compareNumber(a.activeConnections, b.activeConnections),
            },
            {
              title: isEn ? 'Traffic' : '流量',
              width: 155,
              sorter: (a, b) => compareNumber(a.bytesIn + a.bytesOut, b.bytesIn + b.bytesOut),
              render: (_, r) => <span className="tabular-nums">{`↑${formatBytes(r.bytesIn)} ↓${formatBytes(r.bytesOut)}`}</span>,
            },
            {
              title: isEn ? 'Started' : '启动',
              dataIndex: 'startedAt',
              width: 95,
              sorter: (a, b) => compareAge(a.startedAt, b.startedAt),
              render: formatAge,
            },
            {
              title: isEn ? 'Actions' : '操作',
              width: 90,
              render: (_, r) => (
                <button
                  type="button"
                  className="k8s-action-btn k8s-action-btn--danger"
                  disabled={stoppingForwardId === r.id}
                  onClick={() => void stopForward(r.id)}
                >
                  {stoppingForwardId === r.id && <LoadingOutlined />}
                  <span>{isEn ? 'Stop' : '停止'}</span>
                </button>
              ),
            },
          ]}
        />
      )}

      <Drawer
        width="min(880px, 88vw)"
        open={Boolean(epTarget)}
        onClose={() => { setEpTarget(null); setEpDetail(null); }}
        title={epTarget ? `Endpoints · ${epTarget.namespace}/${epTarget.name}` : ''}
      >
        <Table<EndpointAddressItem>
          size="small"
          rowKey={(r) => `${r.ip}-${r.ready}`}
          loading={epLoading}
          pagination={false}
          dataSource={epDetail?.addresses || []}
          columns={[
            {
              title: 'IP',
              dataIndex: 'ip',
              width: 140,
              sorter: (a, b) => compareIP(a.ip, b.ip),
              render: (v: string) => <span className="mono-text">{v}</span>,
            },
            {
              title: isEn ? 'Node' : '节点',
              dataIndex: 'nodeName',
              width: 150,
              ellipsis: true,
              sorter: (a, b) => compareText(a.nodeName, b.nodeName),
            },
            {
              title: isEn ? 'Target' : '目标',
              dataIndex: 'target',
              ellipsis: true,
              sorter: (a, b) => compareText(a.target, b.target),
            },
            {
              title: isEn ? 'Status' : '状态',
              dataIndex: 'ready',
              width: 95,
              sorter: (a, b) => compareBoolean(a.ready, b.ready),
              render: (ok: boolean) => <StatusTag status={ok ? 'Ready' : 'NotReady'} />,
            },
          ]}
        />
      </Drawer>
    </Flex>
  );
};
