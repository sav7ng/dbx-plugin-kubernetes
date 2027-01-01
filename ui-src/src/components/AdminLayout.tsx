import React, { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Breadcrumb,
  Button,
  Divider,
  Dropdown,
  Flex,
  Layout,
  Menu,
  Select,
  Space,
  Tooltip,
  Typography,
  message,
  theme,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  ApiOutlined,
  AppstoreOutlined,
  CloudServerOutlined,
  ClusterOutlined,
  ContainerOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  FileTextOutlined,
  GithubOutlined,
  HomeOutlined,
  MoonOutlined,
  PlusOutlined,
  ReloadOutlined,
  StarFilled,
  SunOutlined,
  SwapOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { openExternalUrl } from '../bridge/dbx';
import { useWorkbench, type ThemeMode } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import { filterAndSortNamespaces } from '../utils/namespaceSwitcher';
import { ConnectionPickerView } from './ConnectionPickerView';
import { PinnedSidebarSection } from './PinnedSidebarSection';

const { Header, Sider, Content } = Layout;

export const AdminLayout: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { token } = theme.useToken();
  const {
    t,
    locale,
    connectionId,
    connectionName,
    connectingConnectionId,
    connectError,
    openSwitcher,
    status,
    metaLoading,
    namespaces,
    namespacesLoading,
    namespace,
    setNamespace,
    isDark,
    hostAppearance,
    themeMode,
    setThemeMode,
    triggerRefresh,
    openCreateResource,
    pinnedItems,
  } = useWorkbench();
  const isEn = locale === 'en';

  useEffect(() => {
    if (connectError && connectionId) {
      message.error(connectError);
    }
  }, [connectError, connectionId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest('.xterm, .k8s-code-editor-shell')))
      ) {
        return;
      }
      e.preventDefault();
      openSwitcher();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSwitcher]);

  const themeMenuItems: MenuProps['items'] = [
    {
      key: 'auto',
      icon: <DesktopOutlined />,
      label: isEn
        ? `Follow DBX (${hostAppearance === 'dark' ? 'Dark' : 'Light'})${themeMode === 'auto' ? ' ✓' : ''}`
        : `跟随 DBX（${hostAppearance === 'dark' ? '深色' : '浅色'}）${themeMode === 'auto' ? ' ✓' : ''}`,
    },
    {
      key: 'light',
      icon: <SunOutlined />,
      label: `${isEn ? 'Light mode' : '浅色模式'}${themeMode === 'light' ? ' ✓' : ''}`,
    },
    {
      key: 'dark',
      icon: <MoonOutlined />,
      label: `${isEn ? 'Dark mode' : '深色模式'}${themeMode === 'dark' ? ' ✓' : ''}`,
    },
  ];

  const pluginVersion = __PLUGIN_VERSION__;
  const pluginSource = __PLUGIN_SOURCE__;
  const repoLabel = pluginSource.replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '') || pluginSource;

  const handleOpenSource = async () => {
    const result = await openExternalUrl(pluginSource);
    if (result === 'copied') {
      message.success(isEn ? `Copied: ${pluginSource}` : `已复制开源地址：${pluginSource}`);
    }
  };

  const routeMeta: Record<string, { group: string; title: string }> = {
    '/': { group: t.groupOverview, title: t.navDashboard },
    '/clusters': { group: t.groupOverview, title: t.navClusterList },
    '/cluster': { group: t.groupCluster, title: t.navCluster },
    '/workloads': { group: t.groupWorkloads, title: t.navWorkloads },
    '/pods': { group: t.groupWorkloads, title: t.navPods },
    '/network': { group: t.groupNetwork, title: t.navNetwork },
    '/configs': { group: t.groupConfig, title: t.navConfigs },
    '/storage': { group: t.groupConfig, title: t.navStorage },
    '/extensions': { group: t.groupExtensions, title: t.navExtensions },
    '/mcp': { group: t.groupSystem, title: t.navMcp },
  };

  const menuItems: MenuProps['items'] = [
    {
      type: 'group',
      label: t.groupOverview,
      children: [
        { key: '/', icon: <DashboardOutlined />, label: t.navDashboard },
        { key: '/clusters', icon: <CloudServerOutlined />, label: t.navClusterList },
      ],
    },
    {
      type: 'group',
      label: t.groupCluster,
      children: [{ key: '/cluster', icon: <ClusterOutlined />, label: t.navCluster }],
    },
    {
      type: 'group',
      label: t.groupWorkloads,
      children: [
        { key: '/workloads', icon: <AppstoreOutlined />, label: t.navWorkloads },
        { key: '/pods', icon: <ContainerOutlined />, label: t.navPods },
      ],
    },
    {
      type: 'group',
      label: t.groupNetwork,
      children: [{ key: '/network', icon: <CloudServerOutlined />, label: t.navNetwork }],
    },
    {
      type: 'group',
      label: t.groupConfig,
      children: [
        { key: '/configs', icon: <FileTextOutlined />, label: t.navConfigs },
        { key: '/storage', icon: <DatabaseOutlined />, label: t.navStorage },
      ],
    },
    {
      type: 'group',
      label: t.groupExtensions,
      children: [{ key: '/extensions', icon: <ToolOutlined />, label: t.navExtensions }],
    },
    {
      type: 'group',
      label: t.groupSystem,
      children: [{ key: '/mcp', icon: <ApiOutlined />, label: t.navMcp }],
    },
  ];

  const handleRefresh = () => {
    setSpinning(true);
    triggerRefresh();
    window.setTimeout(() => setSpinning(false), 380);
  };

  const isGlobalRefreshing = spinning || metaLoading || namespacesLoading;

  const pathParts = location.pathname.split('/').filter(Boolean);
  const selectedRoute = pathParts.length === 0 ? '/' : `/${pathParts[0]}`;
  const isWorkloadDetail = pathParts[0] === 'workloads' && pathParts.length >= 4;
  const workloadDetailName = isWorkloadDetail ? decodeURIComponent(pathParts[3]) : '';
  const currentMeta = routeMeta[selectedRoute] || { group: t.appName, title: t.navDashboard };
  const connBadgeStatus = connectingConnectionId
    ? 'processing'
    : !connectionId
      ? 'default'
      : status?.connected ? 'success' : status ? 'error' : 'processing';
  const pillLabel = connectingConnectionId
    ? (isEn ? 'Connecting...' : '正在连接...')
    : connectionId
      ? connectionName
      : (isEn ? 'Select Cluster' : '选择集群');

  const starredNsKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of pinnedItems) {
      if (item.kind === 'namespace') set.add(item.key);
    }
    return set;
  }, [pinnedItems]);

  const sortedNamespaces = useMemo(
    () => filterAndSortNamespaces(namespaces, starredNsKeys, '', true),
    [namespaces, starredNsKeys],
  );

  const connectionPill = (
    <Tooltip title={isEn ? 'Switch Cluster / Namespace (⌘K)' : '切换集群 / 命名空间（⌘K）'}>
      <button
        type="button"
        onClick={openSwitcher}
        className="k8s-header-cluster-pill mono-text"
        aria-label={t.switchClusterNamespace}
      >
        <Badge status={connBadgeStatus} />
        <span className="k8s-header-cluster-pill-name">{pillLabel}</span>
        <SwapOutlined className="k8s-header-cluster-pill-icon" />
      </button>
    </Tooltip>
  );

  const nsOptions = [
    { value: '', label: t.allNamespaces, searchLabel: t.allNamespaces },
    ...sortedNamespaces.map((ns) => {
      const starred = starredNsKeys.has(ns.name);
      return {
        value: ns.name,
        searchLabel: ns.name,
        label: starred ? (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <StarFilled style={{ color: '#f59e0b', fontSize: 10, flexShrink: 0 }} />
            <span>{ns.name}</span>
          </span>
        ) : ns.name,
      };
    }),
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        width={248}
        theme={isDark ? 'dark' : 'light'}
        style={{
          background: 'var(--k8s-bg-sidebar, var(--k8s-bg-surface))',
          borderRight: `1px solid ${token.colorBorderSecondary}`,
          position: 'sticky',
          top: 0,
          height: '100vh',
          overflow: 'hidden',
          zIndex: 25,
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 48px)' }}>
          <Flex
            align="center"
            justify={collapsed ? 'center' : 'flex-start'}
            gap={SPACE.xs}
            onClick={() => navigate('/')}
            style={{
              height: 54,
              flexShrink: 0,
              padding: collapsed ? '0 12px' : '0 16px',
              borderBottom: `1px solid ${token.colorBorderSecondary}`,
              cursor: 'pointer',
            }}
          >
            <svg viewBox="0 0 64 64" width="28" height="28" fill="none" aria-label="Kubernetes" data-brand-style="sav7ng-ceramic-halo" style={{ flexShrink: 0 }}>
              <defs>
                <linearGradient id="k8s-nav-halo" x1="2.6" y1="2.6" x2="61.4" y2="61.4" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.95" />
                  <stop offset="50%" stopColor="#0891b2" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#0e7490" stopOpacity="0.82" />
                </linearGradient>
                <linearGradient id="k8s-nav-ceramic" x1="5.6" y1="5.6" x2="58.4" y2="58.4" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="58%" stopColor="#f8fafc" />
                  <stop offset="100%" stopColor="#eef2f6" />
                </linearGradient>
                <radialGradient id="k8s-nav-wash" cx="49" cy="13" r="38" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#67e8f9" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="k8s-nav-sheen" cx="14" cy="51" r="30" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#67e8f9" stopOpacity="0.09" />
                  <stop offset="100%" stopColor="#67e8f9" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="k8s-nav-accent" x1="14" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#0891b2" />
                  <stop offset="100%" stopColor="#0e7490" />
                </linearGradient>
                <clipPath id="k8s-nav-clip">
                  <rect x="5.6" y="5.6" width="52.8" height="52.8" rx="13.4" />
                </clipPath>
              </defs>
              <rect x="2.6" y="2.6" width="58.8" height="58.8" rx="16.4" fill="none" stroke="url(#k8s-nav-halo)" strokeWidth="1.4" />
              <g clipPath="url(#k8s-nav-clip)">
                <rect x="5.6" y="5.6" width="52.8" height="52.8" rx="13.4" fill="url(#k8s-nav-ceramic)" />
                <rect x="5.6" y="5.6" width="52.8" height="52.8" fill="url(#k8s-nav-wash)" />
                <rect x="5.6" y="5.6" width="52.8" height="52.8" fill="url(#k8s-nav-sheen)" />
              </g>
              <rect x="6.1" y="6.1" width="51.8" height="51.8" rx="12.9" fill="none" stroke="#cbd5e1" strokeOpacity="0.72" strokeWidth="1" />
              <rect x="7" y="7" width="50" height="50" rx="12" fill="none" stroke="#ffffff" strokeOpacity="0.92" strokeWidth="0.9" />
              <g transform="translate(32 32) scale(0.94) translate(-32 -32)">
                <polygon points="32,12 49.3,22 49.3,42 32,52 14.7,42 14.7,22" fill="#67e8f9" fillOpacity="0.18" stroke="#67e8f9" strokeOpacity="0.62" strokeWidth="1.8" strokeLinejoin="round" />
                <circle cx="32" cy="32" r="10.8" fill="none" stroke="url(#k8s-nav-accent)" strokeWidth="2.9" />
                <line x1="32" y1="15.2" x2="32" y2="27.2" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="45.2" y1="21.5" x2="35.8" y2="29" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="48.4" y1="35.8" x2="36.7" y2="33.1" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="39.3" y1="47.2" x2="34.1" y2="36.3" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="24.7" y1="47.2" x2="29.9" y2="36.3" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="15.6" y1="35.8" x2="27.3" y2="33.1" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <line x1="18.8" y1="21.5" x2="28.2" y2="29" stroke="url(#k8s-nav-accent)" strokeWidth="2.6" strokeLinecap="round" />
                <circle cx="32" cy="32" r="5.1" fill="url(#k8s-nav-accent)" />
                <circle cx="32" cy="32" r="2.1" fill="#ffffff" />
              </g>
            </svg>
            {!collapsed && (
              <div style={{ lineHeight: 1.2, overflow: 'hidden' }}>
                <Typography.Text strong style={{ display: 'block', fontSize: 13 }}>
                  {t.appName}
                </Typography.Text>
                <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                  {t.appSubtitle}
                </Typography.Text>
              </div>
            )}
          </Flex>
          <div style={{ flex: 1, overflowY: 'auto', minHeight: 0 }}>
            <Menu
              className="k8s-sider-menu"
              theme={isDark ? 'dark' : 'light'}
              mode="inline"
              selectedKeys={[selectedRoute]}
              items={menuItems}
              onClick={({ key }) => navigate(key)}
              style={{ borderRight: 0, marginTop: 6, background: 'transparent' }}
            />
            {pinnedItems.length > 0 && (
              <div style={{ marginTop: 8, borderTop: '1px solid var(--k8s-border-subtle)' }}>
                <PinnedSidebarSection collapsed={collapsed} onExpandSidebar={() => setCollapsed(false)} />
              </div>
            )}
          </div>
          <div
            style={{
              flexShrink: 0,
              borderTop: '1px solid var(--k8s-border-subtle)',
              padding: collapsed ? '10px 6px' : '10px 16px',
            }}
          >
            <Tooltip placement={collapsed ? 'right' : 'top'} title={`v${pluginVersion} · ${pluginSource}`}>
              {collapsed ? (
                <button
                  type="button"
                  onClick={() => void handleOpenSource()}
                  aria-label={pluginSource}
                  style={{
                    width: '100%',
                    border: 'none',
                    background: 'transparent',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 2,
                    color: 'var(--k8s-text-tertiary)',
                    fontSize: 10,
                  }}
                >
                  <GithubOutlined style={{ fontSize: 14, color: 'var(--k8s-text-secondary)' }} />
                  <span className="tabular-nums">{`v${pluginVersion}`}</span>
                </button>
              ) : (
                <Flex vertical gap={3}>
                  <Flex align="center" justify="space-between">
                    <Typography.Text className="tabular-nums" style={{ fontSize: 11, color: 'var(--k8s-text-tertiary)' }}>
                      {`v${pluginVersion}`}
                    </Typography.Text>
                    <Typography.Text style={{ fontSize: 11, color: 'var(--k8s-text-tertiary)' }}>
                      Apache-2.0
                    </Typography.Text>
                  </Flex>
                  <button
                    type="button"
                    onClick={() => void handleOpenSource()}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      cursor: 'pointer',
                      padding: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--k8s-text-secondary)',
                      fontSize: 11,
                      textAlign: 'left',
                      overflow: 'hidden',
                    }}
                  >
                    <GithubOutlined style={{ flexShrink: 0, fontSize: 12 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {repoLabel}
                    </span>
                  </button>
                </Flex>
              )}
            </Tooltip>
          </div>
        </div>
      </Sider>

      <Layout style={{ background: token.colorBgLayout, minWidth: 0 }}>
        <Header
          style={{
            height: 54,
            lineHeight: 'normal',
            padding: '0 24px',
            background: 'var(--k8s-header-bg)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
            position: 'sticky',
            top: 0,
            zIndex: 20,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Flex align="center" justify="space-between" gap={SPACE.sm} style={{ width: '100%' }}>
            <Flex align="center" gap={SPACE.xs} style={{ minWidth: 0, flex: 1 }}>
              <Breadcrumb
                style={{ fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}
                items={[
                  { title: <a onClick={() => navigate('/clusters')}><HomeOutlined /></a> },
                  {
                    title: isWorkloadDetail ? (
                      <a onClick={() => navigate('/workloads')}>{currentMeta.title}</a>
                    ) : (
                      currentMeta.group
                    ),
                  },
                  {
                    title: isWorkloadDetail ? (
                      <span className="mono-text">{workloadDetailName}</span>
                    ) : (
                      currentMeta.title
                    ),
                  },
                ]}
              />
              <Divider type="vertical" style={{ margin: 0, flexShrink: 0 }} />
              {connectionPill}
              {connectionId && (
                <Select
                  size="small"
                  showSearch
                  loading={namespacesLoading}
                  value={namespace}
                  onChange={setNamespace}
                  options={nsOptions}
                  style={{ width: 170, flexShrink: 0 }}
                  placeholder={t.allNamespaces}
                  aria-label={t.namespace}
                  filterOption={(input, opt) =>
                    String((opt as { searchLabel?: string } | undefined)?.searchLabel || '').toLowerCase().includes(input.toLowerCase())
                  }
                />
              )}
              {status?.gitVersion && (
                <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 11, flexShrink: 0 }}>
                  {status.gitVersion}
                </Typography.Text>
              )}
            </Flex>

            <Space size={SPACE.xs} style={{ flexShrink: 0 }}>
              {connectionId && (
                <Tooltip title={isEn ? 'Create resource from YAML' : '从 YAML 新建资源'}>
                  <Button icon={<PlusOutlined />} onClick={openCreateResource}>
                    YAML
                  </Button>
                </Tooltip>
              )}
              <Dropdown
                trigger={['click']}
                placement="bottomRight"
                menu={{
                  items: themeMenuItems,
                  selectedKeys: [themeMode],
                  onClick: ({ key }) => setThemeMode(key as ThemeMode),
                }}
              >
                <Tooltip
                  title={
                    themeMode === 'auto'
                      ? (isEn ? 'Theme: Follow DBX' : '主题：跟随 DBX')
                      : themeMode === 'dark'
                        ? (isEn ? 'Theme: Dark' : '主题：深色')
                        : (isEn ? 'Theme: Light' : '主题：浅色')
                  }
                >
                  <Button
                    icon={isDark ? <MoonOutlined /> : <SunOutlined />}
                    aria-label={isEn ? 'Switch theme' : '切换主题'}
                  />
                </Tooltip>
              </Dropdown>
              <Tooltip title={t.refresh}>
                <Button icon={<ReloadOutlined spin={isGlobalRefreshing} />} disabled={isGlobalRefreshing} onClick={handleRefresh}>
                  {t.refresh}
                </Button>
              </Tooltip>
            </Space>
          </Flex>
        </Header>

        <Content style={{ padding: '20px 24px 28px' }}>
          <div style={{ maxWidth: 1440, margin: '0 auto' }}>
            {!connectionId ? <ConnectionPickerView /> : <Outlet key={connectionId} />}
          </div>
        </Content>
      </Layout>
    </Layout>
  );
};
