import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Flex,
  Input,
  Modal,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  AppstoreOutlined,
  DashboardOutlined,
  EditOutlined,
  FlagFilled,
  ImportOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { storageGet, storageSet } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import { describeAuthMode, describeStatus, formatTermLabel } from '../utils/k8sTerms';
import { filterAndSortNamespaces } from '../utils/namespaceSwitcher';
import { TermTag } from './TermTag';

const SHOW_ALL_NS_KEY = 'global:switcher-show-all-ns';

/** Clean inline Kubernetes helm wheel icon using currentColor (zero gradient/defs IDs). */
export const K8sHelmIcon: React.FC<{ size?: number; className?: string; style?: React.CSSProperties }> = ({
  size = 18,
  className,
  style,
}) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    style={{ flexShrink: 0, ...style }}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="6.2" />
    <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
    <line x1="12" y1="2.2" x2="12" y2="9.8" />
    <line x1="19.6" y1="6" x2="13.8" y2="10.6" />
    <line x1="21.5" y1="14.2" x2="14.2" y2="12.5" />
    <line x1="16.2" y1="20.8" x2="13" y2="14" />
    <line x1="7.8" y1="20.8" x2="11" y2="14" />
    <line x1="2.5" y1="14.2" x2="9.8" y2="12.5" />
    <line x1="4.4" y1="6" x2="10.2" y2="10.6" />
  </svg>
);

export const ClusterNamespaceSwitcherModal: React.FC = () => {
  const {
    t,
    locale,
    switcherOpen,
    closeSwitcher,
    connectionId,
    connectionName,
    availableConnections,
    connectionsLoading,
    connectingConnectionId,
    connectError,
    refreshConnections,
    selectConnection,
    status,
    metaLoading,
    clusterMetaMap,
    namespaces,
    namespacesLoading,
    namespace,
    setNamespace,
    reconnect,
    openCreateResource,
    pinnedItems,
    isPinned,
    togglePin,
  } = useWorkbench();
  const isEn = locale === 'en';
  const navigate = useNavigate();
  const location = useLocation();

  const [nsFilter, setNsFilter] = useState('');
  const [showAllNs, setShowAllNs] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);

  useEffect(() => {
    void storageGet<boolean>(SHOW_ALL_NS_KEY).then((val) => {
      if (typeof val === 'boolean') setShowAllNs(val);
    });
  }, []);

  useEffect(() => {
    if (switcherOpen) {
      setNsFilter('');
    }
  }, [switcherOpen]);

  const handleShowAllChange = (checked: boolean) => {
    setShowAllNs(checked);
    void storageSet(SHOW_ALL_NS_KEY, checked);
  };

  const starredKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of pinnedItems) {
      if (item.kind === 'namespace') set.add(item.key);
    }
    return set;
  }, [pinnedItems]);

  const visibleNamespaces = useMemo(
    () => filterAndSortNamespaces(namespaces, starredKeys, nsFilter, showAllNs),
    [namespaces, starredKeys, nsFilter, showAllNs],
  );

  const activeMeta = connectionId ? clusterMetaMap[connectionId] : undefined;
  const activeVersion = status?.gitVersion || activeMeta?.gitVersion;
  const activeServerUrl = status?.serverUrl || activeMeta?.serverUrl || '-';
  const activeAuthMode = status?.authMode || activeMeta?.authMode;
  const activeContext = status?.contextName || activeMeta?.contextName;

  const navigateAndClose = (path: string) => {
    closeSwitcher();
    navigate(path);
  };

  const handleSelectNamespace = (ns: string) => {
    setNamespace(ns);
    closeSwitcher();
    if (location.pathname === '/clusters') {
      navigate(ns ? '/workloads' : '/');
    }
  };

  const handleReconnect = async () => {
    if (!connectionId) return;
    setReconnecting(true);
    try {
      await reconnect();
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <Modal
      open={switcherOpen}
      onCancel={closeSwitcher}
      footer={null}
      width={980}
      centered
      destroyOnClose={false}
      className="k8s-switcher-modal"
      title={
        <Flex align="center" justify="space-between" gap={12} style={{ paddingRight: 28 }}>
          <div className="k8s-section-title">
            <span className="k8s-section-accent" />
            <span>{t.switchClusterNamespace}</span>
          </div>
          <span className="k8s-kbd-hint mono-text">⌘K</span>
        </Flex>
      }
    >
      <div className="k8s-switcher-grid">
        {/* Left Column: Cluster List */}
        <div className="k8s-switcher-col k8s-switcher-clusters">
          <div className="k8s-switcher-cluster-list">
            {availableConnections.length === 0 ? (
              <Typography.Text type="secondary" style={{ fontSize: 12, padding: '10px 4px', display: 'block' }}>
                {isEn ? 'No clusters configured' : '暂无集群连接'}
              </Typography.Text>
            ) : (
              availableConnections.map((conn) => {
                const isActive = conn.id === connectionId;
                const isConnecting = connectingConnectionId === conn.id;
                return (
                  <button
                    key={conn.id}
                    type="button"
                    disabled={Boolean(connectingConnectionId)}
                    className={`k8s-switcher-cluster-item ${isActive ? 'k8s-switcher-cluster-item--active' : ''}`}
                    onClick={() => void selectConnection(conn.id)}
                  >
                    {isConnecting ? (
                      <Spin size="small" />
                    ) : (
                      <K8sHelmIcon size={16} />
                    )}
                    <span className="k8s-switcher-cluster-name" title={conn.name}>{conn.name}</span>
                    <span
                      className={`k8s-switcher-dot ${conn.connected || isActive ? 'k8s-switcher-dot--ready' : ''}`}
                    />
                  </button>
                );
              })
            )}
          </div>
          <Flex gap={6} className="k8s-switcher-cluster-footer">
            <Button
              size="small"
              icon={<ReloadOutlined spin={connectionsLoading} />}
              onClick={() => void refreshConnections()}
              style={{ flex: 1 }}
            >
              {isEn ? 'Refresh' : '刷新'}
            </Button>
            <Button
              size="small"
              icon={<AppstoreOutlined />}
              onClick={() => navigateAndClose('/clusters')}
              style={{ flex: 1 }}
            >
              {isEn ? 'All' : '集群列表'}
            </Button>
          </Flex>
        </div>

        {/* Center Column: Active Cluster Session Card */}
        <div className="k8s-switcher-col k8s-switcher-center">
          <Flex align="center" justify="space-between" wrap gap={8} className="k8s-switcher-center-head">
            <Typography.Text style={{ fontSize: 12.5, color: 'var(--k8s-text-secondary)' }}>
              <span style={{ color: '#ef4444', marginRight: 4 }}>*</span>
              {isEn ? 'Cluster Connection Info' : '当前集群连接信息'}
            </Typography.Text>
            <button
              type="button"
              className="k8s-switcher-link k8s-switcher-link--amber"
              onClick={() => navigateAndClose('/mcp')}
            >
              <SafetyCertificateOutlined />
              <span>{isEn ? 'View RBAC & MCP' : '查看权限与 MCP'}</span>
            </button>
          </Flex>

          {connectError && (
            <Alert type="error" showIcon message={connectError} style={{ marginBottom: 10 }} />
          )}

          <Spin spinning={metaLoading}>
          <div className="k8s-switcher-info-card">
            <div className="k8s-switcher-banner">
              <span className="k8s-switcher-radio" />
              <span className="k8s-switcher-banner-title" title={connectionId ? connectionName : undefined}>
                {connectionId
                  ? connectionName
                  : (isEn ? 'No cluster selected' : '未选择集群')}
              </span>
              <Space size={6} style={{ marginLeft: 'auto', flexShrink: 0 }}>
                {activeVersion && (
                  <Tooltip title={activeVersion}>
                    <span className="k8s-switcher-banner-pill mono-text">{activeVersion}</span>
                  </Tooltip>
                )}
                <span className="k8s-switcher-banner-pill">
                  {connectingConnectionId
                    ? (isEn ? 'Connecting' : '连接中')
                    : status?.connected
                      ? (isEn ? 'Ready' : '已就绪')
                      : connectionId
                        ? (isEn ? 'Active' : '已选中')
                        : (isEn ? 'Idle' : '未连接')}
                </span>
              </Space>
            </div>

            <div className="k8s-switcher-info-body">
              <div className="k8s-switcher-kv">
                <span className="k8s-switcher-kv-label">API Server</span>
                <Tooltip title={activeServerUrl !== '-' ? activeServerUrl : undefined}>
                  <span className="k8s-switcher-kv-value mono-text">{activeServerUrl}</span>
                </Tooltip>
              </div>
              <div className="k8s-switcher-kv">
                <span className="k8s-switcher-kv-label">{isEn ? 'Auth / Context' : '认证 / Context'}</span>
                <Space size={[4, 4]} wrap style={{ maxWidth: '100%' }}>
                  {activeAuthMode ? (
                    <TermTag term={describeAuthMode(activeAuthMode)} isEn={isEn} style={{ margin: 0 }} />
                  ) : (
                    <Tag style={{ margin: 0 }}>-</Tag>
                  )}
                  {activeContext && (
                    <Tooltip title={activeContext}>
                      <Tag color="blue" className="k8s-ellipsis-tag mono-text" style={{ margin: 0 }}>
                        {activeContext}
                      </Tag>
                    </Tooltip>
                  )}
                  {status && (
                    <Tag color={status.metricsAvailable ? 'success' : 'default'} style={{ margin: 0 }}>
                      {status.metricsAvailable
                        ? (isEn ? 'Metrics OK' : '指标可用')
                        : (isEn ? 'Metrics N/A' : '无指标服务')}
                    </Tag>
                  )}
                </Space>
              </div>
              <div className="k8s-switcher-kv">
                <span className="k8s-switcher-kv-label">{isEn ? 'Namespace' : '命名空间'}</span>
                <Tooltip title={namespace || t.allNamespaces}>
                  <Tag color="cyan" className="mono-text k8s-ellipsis-tag" style={{ margin: 0 }}>
                    {namespace || t.allNamespaces}
                  </Tag>
                </Tooltip>
              </div>

              <div className="k8s-switcher-inline-actions">
                <button
                  type="button"
                  className="k8s-switcher-link"
                  onClick={() => navigateAndClose('/mcp')}
                >
                  <UserOutlined />
                  <span>{isEn ? 'View user privilege in Cluster' : '查看集群 RBAC 权限'}</span>
                </button>
                {connectionId && (
                  <button
                    type="button"
                    className="k8s-switcher-link"
                    disabled={reconnecting}
                    onClick={() => void handleReconnect()}
                  >
                    <ReloadOutlined spin={reconnecting} />
                    <span>{isEn ? 'Reconnect' : '重新连接'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
          </Spin>

          <div className="k8s-switcher-footer-btns">
            <Button
              block
              icon={<DashboardOutlined />}
              disabled={!connectionId}
              onClick={() => navigateAndClose('/')}
            >
              {isEn ? 'Dashboard' : '集群概览'}
            </Button>
            <Button
              block
              icon={<ImportOutlined />}
              disabled={!connectionId}
              onClick={() => {
                closeSwitcher();
                openCreateResource();
              }}
            >
              {isEn ? 'Import YAML' : '导入 YAML'}
            </Button>
          </div>
        </div>

        {/* Right Column: Starred & Searchable Namespaces */}
        <div className="k8s-switcher-col k8s-switcher-ns-col">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined />}
            placeholder={isEn ? 'Filter by name' : '按名称筛选'}
            value={nsFilter}
            onChange={(e) => setNsFilter(e.target.value)}
            disabled={!connectionId}
          />
          <Checkbox
            checked={showAllNs}
            onChange={(e) => handleShowAllChange(e.target.checked)}
            disabled={!connectionId}
            className="k8s-switcher-show-all"
          >
            {isEn ? 'Show All Namespaces' : '显示全部命名空间'}
          </Checkbox>

          <div className="k8s-switcher-ns-box">
            <div className="k8s-switcher-ns-head">
              <span className="k8s-switcher-ns-star-col">{isEn ? 'Star' : '收藏'}</span>
              <span className="k8s-switcher-ns-name-col">{isEn ? 'Name' : '名称'}</span>
              <span className="k8s-switcher-ns-phase-col">{isEn ? 'Phase' : '状态'}</span>
            </div>

            <div className="k8s-switcher-ns-list">
              {!connectionId ? (
                <Typography.Text type="secondary" style={{ fontSize: 12, padding: 14, display: 'block', textAlign: 'center' }}>
                  {isEn ? 'Select a cluster first' : '请先选择一个集群'}
                </Typography.Text>
              ) : (
                <Spin spinning={namespacesLoading}>
                  {/* Fixed All Namespaces row */}
                  <div
                    role="button"
                    tabIndex={0}
                    className={`k8s-switcher-ns-row ${namespace === '' ? 'k8s-switcher-ns-row--active' : ''}`}
                    onClick={() => handleSelectNamespace('')}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleSelectNamespace(''); }}
                  >
                    <span className="k8s-switcher-ns-star-col" />
                    <span className="k8s-switcher-ns-name-col">
                      {namespace === '' ? (
                        <FlagFilled className="k8s-switcher-ns-flag" />
                      ) : (
                        <span className="k8s-switcher-ns-dot" />
                      )}
                      <span className="k8s-switcher-ns-label">{t.allNamespaces}</span>
                    </span>
                    <span className="k8s-switcher-ns-phase-col">
                      <span className="k8s-switcher-phase-pill">{isEn ? 'All' : '全部'}</span>
                    </span>
                  </div>

                  {visibleNamespaces.map((ns) => {
                    const active = namespace === ns.name;
                    const starred = isPinned('namespace', ns.name);
                    return (
                      <div
                        key={ns.name}
                        role="button"
                        tabIndex={0}
                        className={`k8s-switcher-ns-row ${active ? 'k8s-switcher-ns-row--active' : ''}`}
                        onClick={() => handleSelectNamespace(ns.name)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleSelectNamespace(ns.name); }}
                      >
                        <span className="k8s-switcher-ns-star-col">
                          <button
                            type="button"
                            className={`k8s-switcher-star-btn ${starred ? 'k8s-switcher-star-btn--active' : ''}`}
                            aria-label={starred ? t.unpin : t.pin}
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePin({ kind: 'namespace', key: ns.name, label: ns.name });
                            }}
                          >
                            {starred ? <StarFilled /> : <StarOutlined />}
                          </button>
                        </span>
                        <span className="k8s-switcher-ns-name-col">
                          {active ? (
                            <FlagFilled className="k8s-switcher-ns-flag" />
                          ) : (
                            <span
                              className={`k8s-switcher-ns-dot ${ns.status === 'Active' ? 'k8s-switcher-ns-dot--active' : 'k8s-switcher-ns-dot--warn'}`}
                            />
                          )}
                          <span className="k8s-switcher-ns-label mono-text" title={ns.name}>{ns.name}</span>
                        </span>
                        <span className="k8s-switcher-ns-phase-col">
                          <span
                            className={`k8s-switcher-phase-pill ${ns.status === 'Active' ? 'k8s-switcher-phase-pill--active' : 'k8s-switcher-phase-pill--warn'}`}
                            title={ns.status || 'Active'}
                          >
                            {formatTermLabel(describeStatus(ns.status || 'Active'), isEn)}
                          </span>
                        </span>
                      </div>
                    );
                  })}

                  {!namespacesLoading && visibleNamespaces.length === 0 && (
                    <Typography.Text type="secondary" style={{ fontSize: 12, padding: 14, display: 'block', textAlign: 'center' }}>
                      {isEn ? 'No matching namespaces' : '无匹配命名空间'}
                    </Typography.Text>
                  )}
                </Spin>
              )}
            </div>
          </div>

          <Flex justify="flex-end">
            <button
              type="button"
              className="k8s-switcher-link"
              disabled={!connectionId}
              onClick={() => navigateAndClose('/cluster?tab=namespaces')}
            >
              <EditOutlined />
              <span>{isEn ? 'Manage Namespaces' : '编辑命名空间列表'}</span>
            </button>
          </Flex>
        </div>
      </div>
    </Modal>
  );
};
