import React, { useMemo } from 'react';
import { App as AntdApp, ConfigProvider, Spin } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AdminLayout } from './components/AdminLayout';
import { ClusterNamespaceSwitcherModal } from './components/ClusterNamespaceSwitcherModal';
import { ConnectionPickerView } from './components/ConnectionPickerView';
import { CreateResourceModal } from './components/CreateResourceModal';
import { NodeDetailDrawer } from './components/NodeDetailDrawer';
import { PodDetailDrawer } from './components/PodDetailDrawer';
import { PodExecDrawer } from './components/PodExecDrawer';
import { PodFileBrowserModal } from './components/PodFileBrowserModal';
import { PodLogDrawer } from './components/PodLogDrawer';
import { PortForwardModal } from './components/PortForwardModal';
import { ResourceYamlDrawer } from './components/ResourceYamlDrawer';
import { WorkloadDetailDrawer } from './components/WorkloadDetailDrawer';
import { WorkbenchProvider, useWorkbench } from './context/WorkbenchContext';
import { ClusterPage } from './pages/ClusterPage';
import { ConfigsPage } from './pages/ConfigsPage';
import { ConnectionMcpPage } from './pages/ConnectionMcpPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExtensionsPage } from './pages/ExtensionsPage';
import { NetworkPage } from './pages/NetworkPage';
import { PodsPage } from './pages/PodsPage';
import { StoragePage } from './pages/StoragePage';
import { WorkloadDetailPage } from './pages/WorkloadDetailPage';
import { WorkloadsPage } from './pages/WorkloadsPage';
import { buildAdminTheme } from './theme/theme';

const AppShell: React.FC = () => {
  const { ready, isDark, themeMode, themeTokens, locale } = useWorkbench();
  const antdThemeConfig = useMemo(
    () => buildAdminTheme(isDark, themeMode === 'auto' ? themeTokens : undefined),
    [isDark, themeMode, themeTokens],
  );

  return (
    <ConfigProvider theme={antdThemeConfig} locale={locale === 'en' ? enUS : zhCN}>
      <AntdApp>
        {!ready ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
            <Spin size="large" />
          </div>
        ) : (
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route element={<AdminLayout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/clusters" element={<ConnectionPickerView />} />
                <Route path="/cluster" element={<ClusterPage />} />
                <Route path="/workloads" element={<WorkloadsPage />} />
                <Route path="/workloads/:kind/:namespace/:name" element={<WorkloadDetailPage />} />
                <Route path="/pods" element={<PodsPage />} />
                <Route path="/network" element={<NetworkPage />} />
                <Route path="/configs" element={<ConfigsPage />} />
                <Route path="/storage" element={<StoragePage />} />
                <Route path="/extensions" element={<ExtensionsPage />} />
                <Route path="/mcp" element={<ConnectionMcpPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
            <PodLogDrawer />
            <PodFileBrowserModal />
            <ClusterNamespaceSwitcherModal />
            <PodExecDrawer />
            <PortForwardModal />
            <CreateResourceModal />
            <WorkloadDetailDrawer />
            <PodDetailDrawer />
            <NodeDetailDrawer />
            <ResourceYamlDrawer />
          </MemoryRouter>
        )}
      </AntdApp>
    </ConfigProvider>
  );
};

export const App: React.FC = () => (
  <WorkbenchProvider>
    <AppShell />
  </WorkbenchProvider>
);

export default App;
