import React, { useEffect, useMemo, useState } from 'react';
import { Button, Card, Descriptions, Flex, Input, Select, Space, Table, Tag, Typography } from 'antd';
import { SafetyCertificateOutlined, SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { CopyableId } from '../components/CopyableId';
import { PageHeader } from '../components/PageHeader';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { RBACCheckItem } from '../types/k8s';

interface ToolMeta {
  name: string;
  toolset: string;
  access: 'read' | 'write' | 'full';
  desc: string;
}

const MCP_TOOLS: ToolMeta[] = [
  { name: 'get_cluster_overview', toolset: 'cluster', access: 'read', desc: 'Cluster version, nodes, pods, workloads & Warning events' },
  { name: 'list_nodes', toolset: 'cluster', access: 'read', desc: 'List nodes with Ready status, roles, pods & metrics' },
  { name: 'get_node', toolset: 'cluster', access: 'read', desc: 'Node details, conditions, taints & scheduled pods' },
  { name: 'cordon_node', toolset: 'cluster', access: 'write', desc: 'Cordon or uncordon a cluster node' },
  { name: 'drain_node', toolset: 'cluster', access: 'full', desc: 'Cordon & evict pods via policy/v1 Eviction (destructiveHint)' },
  { name: 'list_namespaces', toolset: 'cluster', access: 'read', desc: 'List cluster namespaces' },
  { name: 'list_quotas', toolset: 'cluster', access: 'read', desc: 'List ResourceQuotas hard/used limits' },
  { name: 'list_workloads', toolset: 'workloads', access: 'read', desc: 'List Deployments/StatefulSets/DaemonSets/Jobs/CronJobs' },
  { name: 'get_workload', toolset: 'workloads', access: 'read', desc: 'Workload summary, owned pods, events & RS revisions' },
  { name: 'scale_workload', toolset: 'workloads', access: 'write', desc: 'Scale Deployment or StatefulSet (0-200)' },
  { name: 'restart_workload', toolset: 'workloads', access: 'write', desc: 'Trigger rolling restart via restartedAt annotation' },
  { name: 'update_workload_image', toolset: 'workloads', access: 'write', desc: 'Update container image reference' },
  { name: 'rollback_deployment', toolset: 'workloads', access: 'write', desc: 'Rollback Deployment to a previous ReplicaSet revision' },
  { name: 'trigger_cronjob', toolset: 'workloads', access: 'write', desc: 'Instantiate a Job manually from a CronJob' },
  { name: 'suspend_cronjob', toolset: 'workloads', access: 'write', desc: 'Suspend or resume a CronJob schedule' },
  { name: 'list_hpas', toolset: 'workloads', access: 'read', desc: 'List autoscaling/v2 HorizontalPodAutoscalers' },
  { name: 'delete_workload', toolset: 'workloads', access: 'full', desc: 'Delete a workload (destructiveHint)' },
  { name: 'list_pods', toolset: 'pods', access: 'read', desc: 'List Pods with status, restarts, node & IP' },
  { name: 'get_pod', toolset: 'pods', access: 'read', desc: 'Pod detail with masked sensitive env values' },
  { name: 'get_pod_logs', toolset: 'pods', access: 'read', desc: 'Redacted Pod logs (512KB cap, previous supported)' },
  { name: 'list_events', toolset: 'pods', access: 'read', desc: 'List Normal/Warning events newest first' },
  { name: 'exec_pod_command', toolset: 'pods', access: 'full', desc: 'Run bounded command inside Pod (1-30s, 64KB redacted)' },
  { name: 'delete_pod', toolset: 'pods', access: 'full', desc: 'Delete/recreate a Pod (destructiveHint)' },
  { name: 'list_services', toolset: 'network', access: 'read', desc: 'List Services with ready/not-ready Endpoints counts' },
  { name: 'get_service_endpoints', toolset: 'network', access: 'read', desc: 'Inspect backend Endpoint addresses' },
  { name: 'list_ingresses', toolset: 'network', access: 'read', desc: 'List Ingress rules, classes & TLS status' },
  { name: 'list_network_policies', toolset: 'network', access: 'read', desc: 'List NetworkPolicies selectors and rules' },
  { name: 'list_configmaps', toolset: 'configs', access: 'read', desc: 'List ConfigMaps metadata & keys' },
  { name: 'get_configmap', toolset: 'configs', access: 'read', desc: 'Read full ConfigMap key/value data' },
  { name: 'list_secrets', toolset: 'configs', access: 'read', desc: 'Secret metadata & key names ONLY (zero values)' },
  { name: 'list_storage', toolset: 'configs', access: 'read', desc: 'List PVC, PV & StorageClasses' },
  { name: 'list_crds', toolset: 'extensions', access: 'read', desc: 'List CustomResourceDefinitions (apiextensions.k8s.io/v1)' },
  { name: 'list_custom_resources', toolset: 'extensions', access: 'read', desc: 'List custom resource instances read-only' },
  { name: 'list_helm_releases', toolset: 'extensions', access: 'read', desc: 'List Helm v3 releases (metadata only)' },
  { name: 'get_helm_release', toolset: 'extensions', access: 'read', desc: 'Helm v3 history, redacted values & resource index' },
  { name: 'check_cluster_readiness', toolset: 'release', access: 'read', desc: 'Atomic pre-release cluster/node/workload gate' },
  { name: 'rollout_image_and_wait', toolset: 'release', access: 'write', desc: 'Update image & poll rollout (max 600s) with diagnostics' },
  { name: 'get_resource_yaml', toolset: 'release', access: 'read', desc: 'Clean YAML (Secret values masked as <REDACTED>)' },
];

export const ConnectionMcpPage: React.FC = () => {
  const { connectionId, status, namespace, locale } = useWorkbench();
  const isEn = locale === 'en';
  const [toolset, setToolset] = useState('all');
  const [kw, setKw] = useState('');
  const [rbac, setRbac] = useState<RBACCheckItem[]>([]);
  const [checking, setChecking] = useState(false);

  const runRbacCheck = async () => {
    if (!connectionId) return;
    setChecking(true);
    try {
      const res = await invokeRPC<{ items: RBACCheckItem[] }>('k8s/rbac/check', { connectionId, namespace });
      setRbac(res.items || []);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    setRbac([]);
  }, [connectionId, namespace]);

  const filteredTools = useMemo(() => {
    const q = kw.trim().toLowerCase();
    return MCP_TOOLS.filter((t) => {
      if (toolset !== 'all' && t.toolset !== toolset) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.desc.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [toolset, kw]);

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Connection & MCP' : '连接与 MCP'}
        subtitle={isEn ? 'Cluster diagnostics, RBAC self-check, and 38 MCP tools catalog.' : '集群连接诊断、RBAC 权限自检与 38 个 MCP 工具目录。'}
      />

      <Card
        title={isEn ? 'Cluster Diagnostics' : '集群连接诊断'}
        extra={
          <Button icon={<SafetyCertificateOutlined />} loading={checking} onClick={() => void runRbacCheck()}>
            {isEn ? 'Run RBAC Self-Check' : '执行 RBAC 权限自检'}
          </Button>
        }
      >
        <Descriptions size="small" bordered column={2}>
          <Descriptions.Item label="API Server"><span className="mono-text">{status?.serverUrl || '-'}</span></Descriptions.Item>
          <Descriptions.Item label={isEn ? 'Version' : '集群版本'}>{status?.gitVersion || '-'}</Descriptions.Item>
          <Descriptions.Item label={isEn ? 'Auth Mode' : '认证模式'}><Tag>{status?.authMode || '-'}</Tag></Descriptions.Item>
          <Descriptions.Item label="Context">{status?.contextName || '-'}</Descriptions.Item>
          <Descriptions.Item label="Metrics Server">
            <Tag color={status?.metricsAvailable ? 'success' : 'default'}>
              {status?.metricsAvailable ? (isEn ? 'Available' : '可用') : (isEn ? 'Unavailable (fallback mode)' : '不可用（已降级）')}
            </Tag>
          </Descriptions.Item>
          <Descriptions.Item label="External MCP Prefix">
            <CopyableId value="dbx_kubernetes__" />
          </Descriptions.Item>
        </Descriptions>

        {rbac.length > 0 && (
          <Table
            style={{ marginTop: 14 }}
            size="small"
            rowKey={(r) => `${r.resource}:${r.verb}`}
            pagination={false}
            dataSource={rbac}
            columns={[
              { title: 'Resource', dataIndex: 'resource', width: 220, render: (v: string) => <span className="mono-text">{v}</span> },
              { title: 'Verb', dataIndex: 'verb', width: 90, render: (v: string) => <Tag>{v}</Tag> },
              { title: isEn ? 'Allowed' : '结果', dataIndex: 'allowed', width: 100, render: (ok: boolean) => <Tag color={ok ? 'success' : 'error'}>{ok ? 'Allow' : 'Deny'}</Tag> },
              { title: 'Reason', dataIndex: 'reason', ellipsis: true },
            ]}
          />
        )}
      </Card>

      <Card
        title={isEn ? `MCP Tools (${filteredTools.length} / 38)` : `MCP 工具目录（${filteredTools.length} / 38）`}
        extra={
          <Space wrap>
            <Select
              size="small"
              value={toolset}
              onChange={setToolset}
              style={{ width: 155 }}
              options={[
                { value: 'all', label: isEn ? 'All toolsets' : '全部 Toolsets' },
                { value: 'cluster', label: 'cluster (7)' },
                { value: 'workloads', label: 'workloads (10)' },
                { value: 'pods', label: 'pods (6)' },
                { value: 'network', label: 'network (4)' },
                { value: 'configs', label: 'configs (4)' },
                { value: 'extensions', label: 'extensions (4)' },
                { value: 'release', label: 'release (3)' },
              ]}
            />
            <Input
              size="small"
              allowClear
              prefix={<SearchOutlined />}
              placeholder={isEn ? 'Search tools...' : '搜索工具名...'}
              value={kw}
              onChange={(e) => setKw(e.target.value)}
              style={{ width: 200 }}
            />
          </Space>
        }
      >
        <Table
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={filteredTools}
          scroll={{ x: 760 }}
          columns={[
            {
              title: isEn ? 'Tool Name' : '工具名（点击复制）',
              dataIndex: 'name',
              width: 260,
              render: (v: string) => <CopyableId value={`dbx_kubernetes__${v}`} />,
            },
            { title: 'Toolset', dataIndex: 'toolset', width: 110, render: (v: string) => <Tag>{v}</Tag> },
            {
              title: isEn ? 'Access' : '权限级别',
              dataIndex: 'access',
              width: 90,
              render: (v: string) => (
                <Tag color={v === 'read' ? 'blue' : v === 'write' ? 'warning' : 'error'}>{v}</Tag>
              ),
            },
            {
              title: isEn ? 'Description' : '说明',
              dataIndex: 'desc',
              render: (v: string) => <Typography.Text type="secondary" style={{ fontSize: 12 }}>{v}</Typography.Text>,
            },
          ]}
        />
      </Card>
    </Flex>
  );
};
