import React, { useEffect, useMemo, useState } from 'react';
import { Button, Card, Descriptions, Flex, Input, Select, Space, Spin, Table, Tag, Tooltip, Typography, message } from 'antd';
import { DashboardOutlined, ReloadOutlined, SafetyCertificateOutlined, SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { invokeRPC } from '../bridge/dbx';
import { CopyableId } from '../components/CopyableId';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { TermTag } from '../components/TermTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { RBACCheckItem } from '../types/k8s';
import { describeAuthMode, describeMcpAccess, describeMcpToolset, describeRbacVerb } from '../utils/k8sTerms';
import { compareBoolean, compareText } from '../utils/tableSort';

interface ToolMeta {
  name: string;
  toolset: string;
  access: 'read' | 'write' | 'full';
  desc: string;
  descZh: string;
}

const MCP_TOOLS: ToolMeta[] = [
  { name: 'get_cluster_overview', toolset: 'cluster', access: 'read', desc: 'Cluster version, nodes, pods, workloads & Warning events', descZh: '获取集群版本、节点、Pod、工作负载与告警事件概览' },
  { name: 'list_nodes', toolset: 'cluster', access: 'read', desc: 'List nodes with Ready status, roles, pods & metrics', descZh: '列举集群节点及就绪状态、角色、Pod 数与负载指标' },
  { name: 'get_node', toolset: 'cluster', access: 'read', desc: 'Node details, conditions, taints & scheduled pods', descZh: '查看单个节点的健康状态项、污点与已调度 Pod' },
  { name: 'cordon_node', toolset: 'cluster', access: 'write', desc: 'Cordon or uncordon a cluster node', descZh: '隔离节点（禁止调度新 Pod）或恢复节点调度' },
  { name: 'drain_node', toolset: 'cluster', access: 'full', desc: 'Cordon & evict pods via policy/v1 Eviction (destructiveHint)', descZh: '隔离节点并通过 policy/v1 安全驱逐可迁移 Pod（高危操作）' },
  { name: 'list_namespaces', toolset: 'cluster', access: 'read', desc: 'List cluster namespaces', descZh: '列举集群全部命名空间' },
  { name: 'list_quotas', toolset: 'cluster', access: 'read', desc: 'List ResourceQuotas hard/used limits', descZh: '列举资源配额（ResourceQuota）已用量与上限' },
  { name: 'list_workloads', toolset: 'workloads', access: 'read', desc: 'List Deployments/StatefulSets/DaemonSets/Jobs/CronJobs', descZh: '列举各类工作负载（Deployment/StatefulSet/DaemonSet/Job/CronJob）' },
  { name: 'get_workload', toolset: 'workloads', access: 'read', desc: 'Workload summary, owned pods, events & RS revisions', descZh: '获取工作负载详情、关联 Pod、事件与历史版本' },
  { name: 'scale_workload', toolset: 'workloads', access: 'write', desc: 'Scale Deployment or StatefulSet (0-200)', descZh: '调整 Deployment 或 StatefulSet 副本数（0-200）' },
  { name: 'restart_workload', toolset: 'workloads', access: 'write', desc: 'Trigger rolling restart via restartedAt annotation', descZh: '通过更新 restartedAt 注解触发无中断滚动重启' },
  { name: 'update_workload_image', toolset: 'workloads', access: 'write', desc: 'Update container image reference', descZh: '更新工作负载指定容器的镜像地址与版本标签' },
  { name: 'rollback_deployment', toolset: 'workloads', access: 'write', desc: 'Rollback Deployment to a previous ReplicaSet revision', descZh: '将 Deployment 回滚到指定的历史 ReplicaSet 版本' },
  { name: 'trigger_cronjob', toolset: 'workloads', access: 'write', desc: 'Instantiate a Job manually from a CronJob', descZh: '手动立即从 CronJob 触发执行一次 Job 任务' },
  { name: 'suspend_cronjob', toolset: 'workloads', access: 'write', desc: 'Suspend or resume a CronJob schedule', descZh: '暂停或恢复 CronJob 定时调度计划' },
  { name: 'list_hpas', toolset: 'workloads', access: 'read', desc: 'List autoscaling/v2 HorizontalPodAutoscalers', descZh: '列举水平自动扩缩容策略（HPA）' },
  { name: 'delete_workload', toolset: 'workloads', access: 'full', desc: 'Delete a workload (destructiveHint)', descZh: '删除指定工作负载（高危破坏性操作）' },
  { name: 'list_pods', toolset: 'pods', access: 'read', desc: 'List Pods with status, restarts, node & IP', descZh: '列举 Pod 及其状态、重启次数、所在节点与 IP' },
  { name: 'get_pod', toolset: 'pods', access: 'read', desc: 'Pod detail with masked sensitive env values', descZh: '获取 Pod 详情与容器规格（敏感环境变量自动脱敏）' },
  { name: 'get_pod_logs', toolset: 'pods', access: 'read', desc: 'Redacted Pod logs (512KB cap, previous supported)', descZh: '拉取已脱敏的容器日志（上限 512KB，支持查看前一次崩溃日志）' },
  { name: 'list_events', toolset: 'pods', access: 'read', desc: 'List Normal/Warning events newest first', descZh: '按时间倒序列举常规与告警事件' },
  { name: 'exec_pod_command', toolset: 'pods', access: 'full', desc: 'Run bounded command inside Pod (1-30s, 64KB redacted)', descZh: '在容器内执行受限诊断命令（超时 1-30s，输出 64KB 内自动脱敏）' },
  { name: 'delete_pod', toolset: 'pods', access: 'full', desc: 'Delete/recreate a Pod (destructiveHint)', descZh: '删除指定 Pod（受控制器管理的将自动重建）' },
  { name: 'list_services', toolset: 'network', access: 'read', desc: 'List Services with ready/not-ready Endpoints counts', descZh: '列举 Service 及后端端点（Endpoints）就绪统计' },
  { name: 'get_service_endpoints', toolset: 'network', access: 'read', desc: 'Inspect backend Endpoint addresses', descZh: '查看 Service 对应的后端 Pod 端点 IP 列表' },
  { name: 'list_ingresses', toolset: 'network', access: 'read', desc: 'List Ingress rules, classes & TLS status', descZh: '列举 Ingress 路由规则、网关类与 HTTPS 证书状态' },
  { name: 'list_network_policies', toolset: 'network', access: 'read', desc: 'List NetworkPolicies selectors and rules', descZh: '列举网络隔离策略（NetworkPolicy）的选择器与出入站规则' },
  { name: 'list_configmaps', toolset: 'configs', access: 'read', desc: 'List ConfigMaps metadata & keys', descZh: '列举 ConfigMap 元数据与包含的配置键名' },
  { name: 'get_configmap', toolset: 'configs', access: 'read', desc: 'Read full ConfigMap key/value data', descZh: '读取指定 ConfigMap 的完整键值对内容' },
  { name: 'list_secrets', toolset: 'configs', access: 'read', desc: 'Secret metadata & key names ONLY (zero values)', descZh: '仅列举 Secret 元数据与键名（绝不返回任何密钥明文值）' },
  { name: 'list_storage', toolset: 'configs', access: 'read', desc: 'List PVC, PV & StorageClasses', descZh: '列举存储声明（PVC）、持久卷（PV）与存储类（StorageClass）' },
  { name: 'list_crds', toolset: 'extensions', access: 'read', desc: 'List CustomResourceDefinitions (apiextensions.k8s.io/v1)', descZh: '列举集群已安装的自定义资源定义（CRD）' },
  { name: 'list_custom_resources', toolset: 'extensions', access: 'read', desc: 'List custom resource instances read-only', descZh: '只读列举指定 CRD 下的自定义资源实例' },
  { name: 'list_helm_releases', toolset: 'extensions', access: 'read', desc: 'List Helm v3 releases (metadata only)', descZh: '列举 Helm v3 应用发布记录（仅元数据）' },
  { name: 'get_helm_release', toolset: 'extensions', access: 'read', desc: 'Helm v3 history, redacted values & resource index', descZh: '获取 Helm 发布历史、自动脱敏后的 Values 与资源索引' },
  { name: 'check_cluster_readiness', toolset: 'release', access: 'read', desc: 'Atomic pre-release cluster/node/workload gate', descZh: '发布前原子化检查集群、节点与目标工作负载健康门禁' },
  { name: 'rollout_image_and_wait', toolset: 'release', access: 'write', desc: 'Update image & poll rollout (max 600s) with diagnostics', descZh: '更新镜像并轮询等待滚动发布完成（最长 600s），失败附带诊断' },
  { name: 'get_resource_yaml', toolset: 'release', access: 'read', desc: 'Clean YAML (Secret values masked as <REDACTED>)', descZh: '获取清理后的资源 YAML（Secret 值自动替换为 <REDACTED>）' },
];

export const ConnectionMcpPage: React.FC = () => {
  const { connectionId, connectionName, status, metaLoading, namespace, locale, reconnect } = useWorkbench();
  const isEn = locale === 'en';
  const navigate = useNavigate();
  const [reconnecting, setReconnecting] = useState(false);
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
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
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
      if (q && !t.name.toLowerCase().includes(q) && !t.desc.toLowerCase().includes(q) && !t.descZh.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [toolset, kw]);

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Connection & MCP' : '连接与 MCP'}
        subtitle={isEn ? 'Cluster diagnostics, RBAC self-check, and 38 MCP tools catalog.' : '集群连接诊断、RBAC 权限自检与 38 个 MCP 工具目录。'}
      />

      <div className="k8s-cluster-info-grid">
        <Card
          title={
            <div className="k8s-section-title" style={{ fontSize: 14 }}>
              <span className="k8s-section-accent" />
              <span>{isEn ? 'Cluster Base Info' : '集群基础信息'}</span>
            </div>
          }
          extra={
            <Button
              size="small"
              loading={reconnecting}
              disabled={reconnecting}
              icon={<ReloadOutlined />}
              onClick={async () => {
                setReconnecting(true);
                try {
                  await reconnect();
                  message.success(isEn ? 'Refreshed cluster status' : '已刷新集群状态');
                } catch (err) {
                  message.error(err instanceof Error ? err.message : String(err));
                } finally {
                  setReconnecting(false);
                }
              }}
            >
              {isEn ? 'Refresh' : '刷新'}
            </Button>
          }
        >
          <Spin spinning={metaLoading}>
          <Descriptions size="small" column={1} labelStyle={{ width: 130, color: 'var(--k8s-text-tertiary)' }}>
            <Descriptions.Item label={isEn ? 'Cluster Name' : '名称'}>
              <Space size={[6, 4]} wrap style={{ maxWidth: '100%' }}>
                <Tooltip title={connectionName}>
                  <Typography.Text strong ellipsis style={{ maxWidth: 260 }}>
                    {connectionName}
                  </Typography.Text>
                </Tooltip>
                {metaLoading && !status?.connected ? (
                  <Tag color="processing" style={{ margin: 0 }}>{isEn ? 'Checking' : '检测中'}</Tag>
                ) : (
                  <StatusTag status={status?.connected ? 'Ready' : 'Idle'} style={{ margin: 0 }} />
                )}
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Auth Mode' : '认证方式'}>
              <Space size={[4, 4]} wrap style={{ maxWidth: '100%' }}>
                {status?.authMode ? <TermTag term={describeAuthMode(status.authMode)} isEn={isEn} style={{ margin: 0 }} /> : <Tag style={{ margin: 0 }}>-</Tag>}
                {status?.contextName && (
                  <Tooltip title={status.contextName}>
                    <Tag color="blue" className="k8s-ellipsis-tag mono-text" style={{ margin: 0 }}>
                      {status.contextName}
                    </Tag>
                  </Tooltip>
                )}
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label="API Server">
              <CopyableId value={status?.serverUrl || '-'} />
            </Descriptions.Item>
            <Descriptions.Item label="Kubernetes">
              <span className="mono-text">{status?.gitVersion || '-'}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Platform">
              <span className="mono-text">{status?.platform || '-'}</span>
            </Descriptions.Item>
            <Descriptions.Item label="Metrics Server">
              <Tag color={status?.metricsAvailable ? 'success' : 'default'} style={{ margin: 0 }}>
                {status?.metricsAvailable ? (isEn ? 'Available' : '可用') : (isEn ? 'Unavailable (fallback)' : '不可用（已降级）')}
              </Tag>
            </Descriptions.Item>
          </Descriptions>
          </Spin>
        </Card>

        <Card
          title={
            <div className="k8s-section-title" style={{ fontSize: 14 }}>
              <span className="k8s-section-accent" />
              <span>{isEn ? 'Session & RBAC Check' : '会话与 RBAC 权限'}</span>
            </div>
          }
          extra={
            <Space size={6}>
              <Button size="small" icon={<DashboardOutlined />} onClick={() => navigate('/')}>
                {isEn ? 'Dashboard' : '集群概览'}
              </Button>
              <Button size="small" type="primary" icon={<SafetyCertificateOutlined />} loading={checking} onClick={() => void runRbacCheck()}>
                {isEn ? 'RBAC Check' : '权限自检'}
              </Button>
            </Space>
          }
        >
          <div className="k8s-switcher-banner" style={{ marginBottom: 12 }}>
            <span className="k8s-switcher-radio" />
            <span className="k8s-switcher-banner-title">{connectionName}</span>
            <span className="k8s-switcher-banner-pill mono-text" style={{ marginLeft: 'auto' }}>
              {namespace || (isEn ? 'All NS' : '全部 NS')}
            </span>
          </div>
          <Descriptions size="small" column={1} labelStyle={{ width: 135, color: 'var(--k8s-text-tertiary)' }}>
            <Descriptions.Item label="External MCP Prefix">
              <CopyableId value="dbx_kubernetes__" />
            </Descriptions.Item>
            <Descriptions.Item label={isEn ? 'Default Namespace' : '默认命名空间'}>
              <Tooltip title={status?.defaultNamespace || namespace || 'default'}>
                <Tag color="cyan" className="mono-text k8s-ellipsis-tag" style={{ margin: 0 }}>
                  {status?.defaultNamespace || namespace || 'default'}
                </Tag>
              </Tooltip>
            </Descriptions.Item>
          </Descriptions>
          {(checking || rbac.length > 0) && (
            <Table<RBACCheckItem>
              style={{ marginTop: 12 }}
              size="small"
              rowKey={(r) => `${r.resource}:${r.verb}`}
              loading={checking}
              pagination={false}
              scroll={{ y: 200 }}
              dataSource={rbac}
              columns={[
                {
                  title: isEn ? 'Resource' : '资源类型',
                  dataIndex: 'resource',
                  width: 180,
                  sorter: (a, b) => compareText(a.resource, b.resource),
                  render: (v: string) => <span className="mono-text">{v}</span>,
                },
                {
                  title: isEn ? 'Verb' : '操作动词',
                  dataIndex: 'verb',
                  width: 90,
                  sorter: (a, b) => compareText(a.verb, b.verb),
                  render: (v: string) => <TermTag term={describeRbacVerb(v)} isEn={isEn} />,
                },
                {
                  title: isEn ? 'Allowed' : '校验结果',
                  dataIndex: 'allowed',
                  width: 85,
                  sorter: (a, b) => compareBoolean(a.allowed, b.allowed),
                  render: (ok: boolean) => <Tag color={ok ? 'success' : 'error'}>{ok ? (isEn ? 'Allow' : '允许') : (isEn ? 'Deny' : '拒绝')}</Tag>,
                },
                {
                  title: isEn ? 'Reason' : '原因',
                  dataIndex: 'reason',
                  ellipsis: true,
                  sorter: (a, b) => compareText(a.reason, b.reason),
                },
              ]}
            />
          )}
        </Card>
      </div>

      <Card
        title={isEn ? `MCP Tools (${filteredTools.length} / 38)` : `MCP 工具目录（${filteredTools.length} / 38）`}
        extra={
          <Space wrap>
            <Select
              size="small"
              value={toolset}
              onChange={setToolset}
              style={{ width: 170 }}
              options={[
                { value: 'all', label: isEn ? 'All toolsets' : '全部分组' },
                { value: 'cluster', label: isEn ? 'cluster (7)' : '集群 cluster (7)' },
                { value: 'workloads', label: isEn ? 'workloads (10)' : '工作负载 workloads (10)' },
                { value: 'pods', label: isEn ? 'pods (6)' : '容器组 pods (6)' },
                { value: 'network', label: isEn ? 'network (4)' : '网络 network (4)' },
                { value: 'configs', label: isEn ? 'configs (4)' : '配置与存储 configs (4)' },
                { value: 'extensions', label: isEn ? 'extensions (4)' : '扩展 extensions (4)' },
                { value: 'release', label: isEn ? 'release (3)' : '发布协同 release (3)' },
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
        <Table<ToolMeta>
          size="small"
          rowKey="name"
          pagination={false}
          dataSource={filteredTools}
          scroll={{ x: 800 }}
          columns={[
            {
              title: isEn ? 'Tool Name' : '工具名（点击复制）',
              dataIndex: 'name',
              width: 260,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string) => <CopyableId value={`dbx_kubernetes__${v}`} />,
            },
            {
              title: isEn ? 'Toolset' : '功能分组',
              dataIndex: 'toolset',
              width: 115,
              sorter: (a, b) => compareText(a.toolset, b.toolset),
              render: (v: string) => <TermTag term={describeMcpToolset(v)} isEn={isEn} />,
            },
            {
              title: isEn ? 'Access' : '权限级别',
              dataIndex: 'access',
              width: 100,
              sorter: (a, b) => compareText(a.access, b.access),
              render: (v: string) => <TermTag term={describeMcpAccess(v)} isEn={isEn} />,
            },
            {
              title: isEn ? 'Description' : '说明',
              dataIndex: 'desc',
              sorter: (a, b) => compareText(isEn ? a.desc : a.descZh, isEn ? b.desc : b.descZh),
              render: (_, r) => <Typography.Text type="secondary" style={{ fontSize: 12 }}>{isEn ? r.desc : r.descZh}</Typography.Text>,
            },
          ]}
        />
      </Card>
    </Flex>
  );
};
