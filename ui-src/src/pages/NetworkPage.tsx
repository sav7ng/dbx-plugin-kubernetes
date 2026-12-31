import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Drawer, Flex, Input, Space, Table, Tabs, Tag, message } from 'antd';
import { CopyOutlined, SearchOutlined } from '@ant-design/icons';
import { copyText, invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { EndpointsDetail, IngressSummary, NetworkPolicySummary, PortForwardInfo, ServiceSummary } from '../types/k8s';
import { formatAge, formatBytes } from '../utils/format';

export const NetworkPage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml, openPortForward } = useWorkbench();
  const isEn = locale === 'en';
  const [tab, setTab] = useState<'services' | 'ingresses' | 'policies' | 'forwards'>('services');
  const [keyword, setKeyword] = useState('');
  const [services, setServices] = useState<ServiceSummary[]>([]);
  const [ingresses, setIngresses] = useState<IngressSummary[]>([]);
  const [policies, setPolicies] = useState<NetworkPolicySummary[]>([]);
  const [forwards, setForwards] = useState<PortForwardInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [epDetail, setEpDetail] = useState<EndpointsDetail | null>(null);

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
    try {
      await invokeRPC('k8s/portforward/stop', { connectionId, id });
      message.success(isEn ? 'Port-forward stopped' : '已停止端口转发');
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const openEndpoints = async (svc: ServiceSummary) => {
    try {
      const res = await invokeRPC<EndpointsDetail>('k8s/services/endpoints', {
        connectionId,
        namespace: svc.namespace,
        name: svc.name,
      });
      setEpDetail(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
          { key: 'services', label: 'Services' },
          { key: 'ingresses', label: 'Ingresses' },
          { key: 'policies', label: 'NetworkPolicies' },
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
        </div>
      )}

      {tab === 'services' ? (
        <Table
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={services}
          scroll={{ x: 980 }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 210, ellipsis: true, render: (v: string, r) => <a className="mono-text" onClick={() => void openEndpoints(r)}>{v}</a> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
            { title: isEn ? 'Type' : '类型', dataIndex: 'type', width: 115, render: (v: string) => <Tag>{v}</Tag> },
            { title: 'Cluster IP', dataIndex: 'clusterIp', width: 130, render: (v: string) => <span className="mono-text">{v || '-'}</span> },
            { title: isEn ? 'Ports' : '端口', dataIndex: 'ports', width: 170, render: (p: string[]) => (p || []).join(', ') || '-' },
            {
              title: 'Endpoints',
              width: 110,
              render: (_, r) => (
                <Space size={4}>
                  <Tag color={r.readyEndpoints > 0 ? 'success' : 'default'}>{`${r.readyEndpoints} ready`}</Tag>
                  {r.notReadyEndpoints > 0 && <Tag color="warning">{r.notReadyEndpoints}</Tag>}
                </Space>
              ),
            },
            { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 70, render: formatAge },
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
        <Table
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={ingresses}
          scroll={{ x: 940 }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 200, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
            { title: 'Class', dataIndex: 'ingressClass', width: 110, render: (v: string) => v || '-' },
            { title: 'Hosts', dataIndex: 'hosts', width: 220, ellipsis: true, render: (h: string[]) => (h || []).join(', ') || '*' },
            { title: 'TLS', dataIndex: 'tls', width: 70, render: (v: boolean) => (v ? <Tag color="success">TLS</Tag> : '-') },
            { title: isEn ? 'Rules' : '规则数', width: 80, render: (_, r) => r.rules?.length || 0 },
            { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 70, render: formatAge },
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
          scroll={{ x: 820 }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 210, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130 },
            { title: 'Pod Selector', dataIndex: 'podSelector', width: 200, ellipsis: true, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: 'Types', dataIndex: 'policyTypes', width: 140, render: (pts: string[]) => (pts || []).map((t) => <Tag key={t} color="cyan">{t}</Tag>) },
            { title: 'In / Out', width: 90, render: (_, r) => <span className="tabular-nums">{`${r.ingressRules} / ${r.egressRules}`}</span> },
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
          scroll={{ x: 860 }}
          pagination={false}
          columns={[
            {
              title: isEn ? 'Local Address' : '本地地址',
              dataIndex: 'localAddress',
              width: 190,
              render: (v: string) => (
                <Space size={6}>
                  <span className="mono-text">{v}</span>
                  <button type="button" className="k8s-action-btn" onClick={() => void copyText(`http://${v}`).then((ok) => ok && message.success(isEn ? 'Copied' : '已复制'))}>
                    <CopyOutlined />
                  </button>
                </Space>
              ),
            },
            { title: isEn ? 'Target' : '目标', width: 240, ellipsis: true, render: (_, r) => <span className="mono-text">{`${r.namespace}/${r.pod}:${r.remotePort}`}</span> },
            { title: isEn ? 'Conns' : '活跃连接', dataIndex: 'activeConnections', width: 90 },
            { title: isEn ? 'Traffic' : '流量', width: 150, render: (_, r) => <span className="tabular-nums">{`↑${formatBytes(r.bytesIn)} ↓${formatBytes(r.bytesOut)}`}</span> },
            { title: isEn ? 'Started' : '启动', dataIndex: 'startedAt', width: 80, render: formatAge },
            {
              title: isEn ? 'Actions' : '操作',
              width: 90,
              render: (_, r) => (
                <button type="button" className="k8s-action-btn k8s-action-btn--danger" onClick={() => void stopForward(r.id)}>
                  {isEn ? 'Stop' : '停止'}
                </button>
              ),
            },
          ]}
        />
      )}

      <Drawer
        width={620}
        open={Boolean(epDetail)}
        onClose={() => setEpDetail(null)}
        title={epDetail ? `Endpoints · ${epDetail.namespace}/${epDetail.name}` : ''}
      >
        <Table
          size="small"
          rowKey={(r) => `${r.ip}-${r.ready}`}
          pagination={false}
          dataSource={epDetail?.addresses || []}
          columns={[
            { title: 'IP', dataIndex: 'ip', width: 140, render: (v: string) => <span className="mono-text">{v}</span> },
            { title: isEn ? 'Node' : '节点', dataIndex: 'nodeName', width: 150, ellipsis: true },
            { title: isEn ? 'Target' : '目标', dataIndex: 'target', ellipsis: true },
            { title: isEn ? 'Status' : '状态', dataIndex: 'ready', width: 90, render: (ok: boolean) => <StatusTag status={ok ? 'Ready' : 'NotReady'} /> },
          ]}
        />
      </Drawer>
    </Flex>
  );
};
