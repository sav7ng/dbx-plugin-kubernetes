export type LocaleKey = 'zh-CN' | 'en';

export interface Messages {
  appName: string;
  appSubtitle: string;
  groupOverview: string;
  groupCluster: string;
  groupWorkloads: string;
  groupNetwork: string;
  groupConfig: string;
  groupExtensions: string;
  groupSystem: string;
  navDashboard: string;
  navClusterList: string;
  switchClusterNamespace: string;
  navCluster: string;
  navWorkloads: string;
  navPods: string;
  navNetwork: string;
  navConfigs: string;
  navStorage: string;
  navExtensions: string;
  navMcp: string;
  refresh: string;
  allNamespaces: string;
  namespace: string;
  search: string;
  actions: string;
  status: string;
  age: string;
  cancel: string;
  confirm: string;
  save: string;
  close: string;
  yaml: string;
  logs: string;
  detail: string;
  pinned: string;
  pin: string;
  unpin: string;
  noData: string;
}

const ZH: Messages = {
  appName: 'Kubernetes',
  appSubtitle: '容器云控制台',
  groupOverview: '概览',
  groupCluster: '集群',
  groupWorkloads: '工作负载',
  groupNetwork: '服务与网络',
  groupConfig: '配置与存储',
  groupExtensions: '扩展资源',
  groupSystem: '系统',
  navDashboard: '集群概览',
  navClusterList: '集群列表',
  switchClusterNamespace: '切换集群 / 命名空间',
  navCluster: '集群资源',
  navWorkloads: '工作负载',
  navPods: '容器组 Pods',
  navNetwork: '服务与路由',
  navConfigs: '配置与密钥',
  navStorage: '存储资源',
  navExtensions: 'CRD 与 Helm',
  navMcp: '连接与 MCP',
  refresh: '刷新',
  allNamespaces: '全部命名空间',
  namespace: '命名空间',
  search: '搜索',
  actions: '操作',
  status: '状态',
  age: '存活时间',
  cancel: '取消',
  confirm: '确认',
  save: '保存',
  close: '关闭',
  yaml: 'YAML',
  logs: '日志',
  detail: '详情',
  pinned: '已置顶',
  pin: '置顶',
  unpin: '取消置顶',
  noData: '暂无数据',
};

const EN: Messages = {
  appName: 'Kubernetes',
  appSubtitle: 'Cluster Console',
  groupOverview: 'Overview',
  groupCluster: 'Cluster',
  groupWorkloads: 'Workloads',
  groupNetwork: 'Network',
  groupConfig: 'Config & Storage',
  groupExtensions: 'Extensions',
  groupSystem: 'System',
  navDashboard: 'Cluster Overview',
  navClusterList: 'Cluster List',
  switchClusterNamespace: 'Switch Cluster / Namespace',
  navCluster: 'Cluster Resources',
  navWorkloads: 'Workloads',
  navPods: 'Pods',
  navNetwork: 'Services & Ingress',
  navConfigs: 'Configs & Secrets',
  navStorage: 'Storage',
  navExtensions: 'CRDs & Helm',
  navMcp: 'Connection & MCP',
  refresh: 'Refresh',
  allNamespaces: 'All Namespaces',
  namespace: 'Namespace',
  search: 'Search',
  actions: 'Actions',
  status: 'Status',
  age: 'Age',
  cancel: 'Cancel',
  confirm: 'Confirm',
  save: 'Save',
  close: 'Close',
  yaml: 'YAML',
  logs: 'Logs',
  detail: 'Details',
  pinned: 'PINNED',
  pin: 'Pin',
  unpin: 'Unpin',
  noData: 'No data',
};

export function normalizeLocale(raw?: string): LocaleKey {
  if (!raw) return 'zh-CN';
  return raw.toLowerCase().startsWith('en') ? 'en' : 'zh-CN';
}

export function getMessages(locale: LocaleKey): Messages {
  return locale === 'en' ? EN : ZH;
}
