import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Flex, Input, Modal, Space, Table, Tag, Tooltip, message } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { StatusTag } from '../components/StatusTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { PodListPage, PodSummary } from '../types/k8s';
import { formatAge, formatBytes, formatCPU } from '../utils/format';
import { compareAge, compareIP, compareNumber, compareRatio, compareText } from '../utils/tableSort';

export const PodsPage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openPodLogs, openPodExec, openPodFileBrowser, openPortForward, openPodDetail, openYaml } = useWorkbench();
  const isEn = locale === 'en';
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<PodSummary[]>([]);
  const [continueToken, setContinueToken] = useState('');
  const [remaining, setRemaining] = useState(0);
  const [metricsOK, setMetricsOK] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (appendToken = '') => {
    if (!connectionId) return;
    if (appendToken) setLoadingMore(true);
    else setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<PodListPage>('k8s/pods/listPage', {
        connectionId,
        namespace,
        keyword,
        continueToken: appendToken,
        limit: 200,
      });
      setItems((prev) => (appendToken ? [...prev, ...(res.items || [])] : (res.items || [])));
      setContinueToken(res.continueToken || '');
      setRemaining(res.remainingItemCount || 0);
      setMetricsOK(Boolean(res.metricsAvailable));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [connectionId, namespace, keyword]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load, refreshTick]);

  const confirmDeletePod = (pod: PodSummary) => {
    Modal.confirm({
      title: isEn ? `Delete Pod ${pod.name}?` : `确认删除/重建 Pod ${pod.name}？`,
      content: isEn
        ? 'Controller-managed Pods will be recreated automatically. Standalone Pods will be permanently removed.'
        : '受控制器管理的 Pod 会自动重建；独立 Pod 将被永久移除。',
      okText: isEn ? 'Delete' : '确认删除',
      okButtonProps: { danger: true },
      cancelText: isEn ? 'Cancel' : '取消',
      onOk: async () => {
        try {
          await invokeRPC('k8s/pods/delete', { connectionId, namespace: pod.namespace, name: pod.name });
          message.success(isEn ? `Deleted Pod ${pod.name}` : `已提交删除 Pod：${pod.name}`);
          void load();
        } catch (err) {
          message.error(err instanceof Error ? err.message : String(err));
        }
      },
    });
  };

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Pods' : '容器组 Pods'}
        subtitle={isEn ? 'Live container logs, event diagnostics, YAML inspection, and safe Pod recreation.' : '查看 Pod 状态、实时日志、详情事件、YAML 与安全重建。'}
      />
      {error && <Alert type="error" showIcon message={error} />}

      <div className="k8s-filter-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={isEn ? 'Filter by name, node, or status...' : '搜索 Pod 名称、节点或状态...'}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 280 }}
        />
      </div>

      <Table<PodSummary>
        size="middle"
        rowKey={(r) => `${r.namespace}/${r.name}`}
        loading={loading}
        dataSource={items}
        scroll={{ x: metricsOK ? 1480 : 1340 }}
        pagination={{ pageSize: 20 }}
        columns={[
          {
            title: isEn ? 'Name' : '名称',
            dataIndex: 'name',
            width: 260,
            ellipsis: true,
            sorter: (a, b) => compareText(a.name, b.name),
            render: (v: string, r) => (
              <Tooltip title={v}>
                <a className="mono-text" onClick={() => openPodDetail({ namespace: r.namespace, name: v })}>{v}</a>
              </Tooltip>
            ),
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
            width: 130,
            sorter: (a, b) => compareText(a.status, b.status),
            render: (v: string) => <StatusTag status={v} />,
          },
          {
            title: isEn ? 'Ready' : '就绪',
            width: 90,
            sorter: (a, b) => compareRatio(a.readyContainers, a.totalContainers, b.readyContainers, b.totalContainers),
            render: (_, r) => <span className="tabular-nums">{`${r.readyContainers}/${r.totalContainers}`}</span>,
          },
          {
            title: isEn ? 'Restarts' : '重启',
            dataIndex: 'restartCount',
            width: 95,
            sorter: (a, b) => compareNumber(a.restartCount, b.restartCount),
            render: (v: number) => (v > 0 ? <Tag color={v >= 5 ? 'error' : 'warning'}>{v}</Tag> : <span className="tabular-nums">0</span>),
          },
          ...(metricsOK
            ? [
                {
                  title: isEn ? 'CPU / Mem' : 'CPU / 内存',
                  width: 140,
                  sorter: (a: PodSummary, b: PodSummary) => compareNumber(a.cpuUsageMilli, b.cpuUsageMilli) || compareNumber(a.memUsageBytes, b.memUsageBytes),
                  render: (_: unknown, r: PodSummary) => (
                    <span className="tabular-nums" style={{ fontSize: 12 }}>
                      {`${formatCPU(r.cpuUsageMilli)} / ${formatBytes(r.memUsageBytes)}`}
                    </span>
                  ),
                },
              ]
            : []),
          {
            title: isEn ? 'Node' : '节点',
            dataIndex: 'nodeName',
            width: 150,
            ellipsis: true,
            sorter: (a, b) => compareText(a.nodeName, b.nodeName),
            render: (v: string) => <span className="mono-text">{v || '-'}</span>,
          },
          {
            title: 'Pod IP',
            dataIndex: 'podIp',
            width: 120,
            sorter: (a, b) => compareIP(a.podIp, b.podIp),
            render: (v: string) => <span className="mono-text">{v || '-'}</span>,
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
            width: 330,
            render: (_, r) => (
              <Space size={4} wrap>
                <button type="button" className="k8s-action-btn k8s-action-btn--primary" onClick={() => openPodLogs({ namespace: r.namespace, name: r.name })}>
                  {isEn ? 'Logs' : '日志'}
                </button>
                {r.phase === 'Running' && (
                  <>
                    <button type="button" className="k8s-action-btn" onClick={() => openPodExec({ namespace: r.namespace, name: r.name })}>
                      {isEn ? 'Terminal' : '终端'}
                    </button>
                    <button
                      type="button"
                      className="k8s-action-btn"
                      onClick={() => openPodFileBrowser({ namespace: r.namespace, pod: r.name, container: r.containers?.find((c) => !c.init)?.name })}
                    >
                      {isEn ? 'Files' : '文件'}
                    </button>
                    <button
                      type="button"
                      className="k8s-action-btn"
                      onClick={() => {
                        const firstPort = r.containers?.[0]?.ports?.[0]?.split('/')[0];
                        openPortForward({ namespace: r.namespace, pod: r.name, defaultPort: Number(firstPort) || 8080 });
                      }}
                    >
                      {isEn ? 'Forward' : '转发'}
                    </button>
                  </>
                )}
                <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Pod', namespace: r.namespace, name: r.name })}>
                  YAML
                </button>
                <button type="button" className="k8s-action-btn k8s-action-btn--danger" onClick={() => confirmDeletePod(r)}>
                  {isEn ? 'Delete' : '重建'}
                </button>
              </Space>
            ),
          },
        ]}
      />

      {continueToken && (
        <Flex justify="center">
          <Button loading={loadingMore} onClick={() => void load(continueToken)}>
            {isEn
              ? `Load more Pods${remaining > 0 ? ` (${remaining} remaining)` : ''}`
              : `加载下一页 Pods${remaining > 0 ? `（剩余约 ${remaining} 个）` : ''}`}
          </Button>
        </Flex>
      )}
    </Flex>
  );
};
