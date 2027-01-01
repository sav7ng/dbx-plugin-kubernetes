import React, { useMemo, useState } from 'react';
import { Alert, Button, Flex, Input, Modal, Space, Spin, Tag, Typography } from 'antd';
import { PlusOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { useWorkbench } from '../context/WorkbenchContext';
import { formatRelativeConnected, formatServerHost } from '../utils/clusterMetaCache';
import { K8sHelmIcon } from './ClusterNamespaceSwitcherModal';

export const ConnectionPickerView: React.FC = () => {
  const {
    locale,
    connectionId,
    availableConnections,
    connectionsLoading,
    connectingConnectionId,
    connectError,
    clusterMetaMap,
    refreshConnections,
    selectConnection,
  } = useWorkbench();
  const isEn = locale === 'en';
  const navigate = useNavigate();

  const [keyword, setKeyword] = useState('');
  const [addGuideOpen, setAddGuideOpen] = useState(false);

  const filteredConnections = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return availableConnections;
    return availableConnections.filter((conn) => {
      const meta = clusterMetaMap[conn.id];
      return (
        conn.name.toLowerCase().includes(q) ||
        (meta?.serverUrl || '').toLowerCase().includes(q) ||
        (meta?.gitVersion || '').toLowerCase().includes(q)
      );
    });
  }, [availableConnections, clusterMetaMap, keyword]);

  const handleOpenCluster = async (targetId: string) => {
    await selectConnection(targetId);
    navigate('/');
  };

  return (
    <Flex vertical gap={14} style={{ padding: '4px 0' }}>
      <Flex align="center" justify="space-between" wrap gap={12}>
        <Flex align="center" gap={10}>
          <div className="k8s-section-title">
            <span className="k8s-section-accent" />
            <span>{isEn ? 'Kubernetes Cluster List' : 'Kubernetes 集群列表'}</span>
          </div>
          <Tag className="tabular-nums" style={{ margin: 0 }}>{availableConnections.length}</Tag>
        </Flex>
        <Space size={8} wrap>
          {availableConnections.length > 3 && (
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder={isEn ? 'Filter clusters...' : '搜索集群...'}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              style={{ width: 220 }}
            />
          )}
          <Button
            icon={<ReloadOutlined spin={connectionsLoading} />}
            onClick={() => void refreshConnections()}
          >
            {isEn ? 'Refresh' : '刷新'}
          </Button>
        </Space>
      </Flex>

      {connectError && <Alert type="error" showIcon message={connectError} />}

      <div className="k8s-cluster-list-shell">
        <Spin spinning={connectionsLoading}>
        <div className="k8s-cluster-grid">
          {filteredConnections.map((conn) => {
            const meta = clusterMetaMap[conn.id];
            const isActive = conn.id === connectionId;
            const isConnecting = connectingConnectionId === conn.id;
            const isReady = conn.connected || isActive;
            const hostText = formatServerHost(meta?.serverUrl);
            const versionBadge = meta?.gitVersion ? `K8S-${meta.gitVersion}` : 'Kubernetes';
            const timeLabel = isConnecting
              ? (isEn ? 'Connecting...' : '正在连接...')
              : formatRelativeConnected(meta?.lastConnectedAt, isEn);

            return (
              <button
                key={conn.id}
                type="button"
                disabled={Boolean(connectingConnectionId)}
                className={`k8s-cluster-card ${isActive ? 'k8s-cluster-card--active' : ''}`}
                onClick={() => void handleOpenCluster(conn.id)}
              >
                <div className="k8s-cluster-card-top">
                  <div className="k8s-cluster-card-identity">
                    <span className="k8s-cluster-k-badge">K</span>
                    <div className="k8s-cluster-card-titles">
                      <div className="k8s-cluster-card-name">{conn.name}</div>
                      <span className="k8s-cluster-card-time">{timeLabel}</span>
                    </div>
                  </div>
                  {isConnecting ? (
                    <Spin size="small" />
                  ) : (
                    <K8sHelmIcon size={38} className="k8s-cluster-card-wheel" />
                  )}
                </div>

                <div className="k8s-cluster-card-divider" />

                <div className="k8s-cluster-card-badges">
                  <span
                    className={`k8s-cluster-status-pill ${
                      isConnecting
                        ? 'k8s-cluster-status-pill--connecting'
                        : isReady
                          ? 'k8s-cluster-status-pill--ready'
                          : 'k8s-cluster-status-pill--idle'
                    }`}
                  >
                    {isConnecting
                      ? (isEn ? 'Connecting' : '连接中')
                      : isReady
                        ? (isEn ? 'Ready' : '已就绪')
                        : (isEn ? 'Idle' : '未连接')}
                  </span>
                  <span className="k8s-cluster-version-pill mono-text">{versionBadge}</span>
                  {isActive && (
                    <Tag color="cyan" style={{ margin: 0, marginLeft: 'auto' }}>
                      {isEn ? 'Current' : '当前'}
                    </Tag>
                  )}
                </div>

                <div className="k8s-cluster-card-sub mono-text">
                  {hostText || conn.name}
                </div>
              </button>
            );
          })}

          <button
            type="button"
            className="k8s-cluster-card k8s-cluster-card--add"
            onClick={() => setAddGuideOpen(true)}
          >
            <Space size={8} align="center" className="k8s-cluster-add-label">
              <PlusOutlined style={{ fontSize: 18 }} />
              <span>{isEn ? 'Add Kubernetes' : '添加 Kubernetes 集群'}</span>
            </Space>
            <K8sHelmIcon size={38} className="k8s-cluster-card-wheel k8s-cluster-card-wheel--add" />
          </button>
        </div>
        </Spin>
      </div>

      <Modal
        open={addGuideOpen}
        onCancel={() => setAddGuideOpen(false)}
        title={isEn ? 'Add a Kubernetes Cluster' : '添加 Kubernetes 集群连接'}
        footer={[
          <Button
            key="refresh"
            icon={<ReloadOutlined spin={connectionsLoading} />}
            onClick={() => {
              void refreshConnections();
              setAddGuideOpen(false);
            }}
          >
            {isEn ? 'Refresh List' : '刷新集群列表'}
          </Button>,
          <Button key="ok" type="primary" onClick={() => setAddGuideOpen(false)}>
            {isEn ? 'Got it' : '知道了'}
          </Button>,
        ]}
      >
        <Flex vertical gap={10}>
          <Typography.Paragraph style={{ margin: 0 }}>
            {isEn
              ? 'Cluster connections are managed securely by DBX Host so kubeconfigs, tokens, and client keys stay inside the DBX Secret Store.'
              : 'Kubernetes 集群连接由 DBX 宿主统一托管，确保 Kubeconfig、Token 与客户端私钥安全保存在 DBX 密钥库中。'}
          </Typography.Paragraph>
          <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9, color: 'var(--k8s-text-secondary)' }}>
            <li>
              {isEn
                ? 'Click "New Connection" in the DBX sidebar.'
                : '在 DBX 左侧边栏点击「新建连接」。'}
            </li>
            <li>
              {isEn
                ? 'Choose "Kubernetes" and pick Kubeconfig, Bearer Token, or mTLS Client Certificate.'
                : '选择「Kubernetes」，填写 Kubeconfig（推荐）、Bearer Token 或 mTLS 客户端证书。'}
            </li>
            <li>
              {isEn
                ? 'Optional: attach an SSH tunnel or SOCKS5 proxy layer (supported via proxy_route).'
                : '如需访问内网集群，可在传输层添加 SSH 隧道或 SOCKS5 代理（已支持 proxy_route）。'}
            </li>
            <li>
              {isEn
                ? 'Save and click "Refresh List" here to see the new cluster card.'
                : '保存后回到此处点击「刷新集群列表」即可看到新集群卡片。'}
            </li>
          </ol>
        </Flex>
      </Modal>
    </Flex>
  );
};
