export interface ClusterStatus {
  connected: boolean;
  serverUrl: string;
  authMode: string;
  contextName?: string;
  defaultNamespace?: string;
  gitVersion?: string;
  platform?: string;
  metricsAvailable: boolean;
  connectedAt?: string;
}

export interface RBACCheckItem {
  resource: string;
  verb: string;
  allowed: boolean;
  reason?: string;
}

export interface NodeSummary {
  name: string;
  status: string;
  roles: string[];
  unschedulable: boolean;
  kubeletVersion: string;
  osImage: string;
  containerRuntime: string;
  internalIp: string;
  cpuCapacity: string;
  cpuAllocatable: string;
  cpuUsageMilli?: number;
  cpuAllocMilli: number;
  memCapacity: string;
  memAllocatable: string;
  memUsageBytes?: number;
  memAllocBytes: number;
  podCount: number;
  podAllocatable: number;
  metricsAvailable: boolean;
  labels?: Record<string, string>;
  taints?: string[];
  creationTimestamp: string;
}

export interface NamespaceSummary {
  name: string;
  status: string;
  labels?: Record<string, string>;
  creationTimestamp: string;
}

export interface EventItem {
  namespace: string;
  name: string;
  type: string;
  reason: string;
  message: string;
  count: number;
  objectKind: string;
  objectName: string;
  source: string;
  firstSeen: string;
  lastTimestamp: string;
}

export interface WorkloadContainerImage {
  name: string;
  image: string;
}

export interface WorkloadSummary {
  kind: 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'Job' | 'CronJob';
  name: string;
  namespace: string;
  desired: number;
  ready: number;
  available: number;
  updated: number;
  status: string;
  images: string[];
  containers?: WorkloadContainerImage[];
  schedule?: string;
  suspend?: boolean;
  lastScheduleTime?: string;
  active?: number;
  succeeded?: number;
  failed?: number;
  selector?: Record<string, string>;
  layer?: string;
  description?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  creationTimestamp: string;
}

export interface PodConditionSummary {
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
}

export interface ContainerSummary {
  name: string;
  image: string;
  imagePullPolicy?: string;
  ready: boolean;
  restartCount: number;
  state: string;
  reason?: string;
  message?: string;
  startedAt?: string;
  cpuUsageMilli?: number;
  memUsageBytes?: number;
  ports?: string[];
  init?: boolean;
}

export interface EnvVarSummary {
  name: string;
  value?: string;
  source?: string;
}

export interface ContainerSpecDetail {
  name: string;
  image: string;
  init?: boolean;
  cpuRequest?: string;
  cpuLimit?: string;
  memRequest?: string;
  memLimit?: string;
  env?: EnvVarSummary[];
  probes?: string[];
  volumeMounts?: string[];
}

export interface PodSummary {
  name: string;
  namespace: string;
  phase: string;
  status: string;
  readyContainers: number;
  totalContainers: number;
  restartCount: number;
  nodeName: string;
  podIp: string;
  hostIp: string;
  qosClass?: string;
  ownerKind?: string;
  ownerName?: string;
  conditions?: PodConditionSummary[];
  cpuUsageMilli?: number;
  memUsageBytes?: number;
  metricsAvailable?: boolean;
  containers: ContainerSummary[];
  creationTimestamp: string;
}

export interface PodListPage {
  items: PodSummary[];
  continueToken?: string;
  remainingItemCount?: number;
  metricsAvailable: boolean;
}

export interface WorkloadLogsResult {
  kind: string;
  namespace: string;
  name: string;
  pods: string[];
  content: string;
  truncated: boolean;
}

export interface NodeDrainResult {
  node: string;
  evicted: string[];
  skipped: string[];
  errors?: string[];
}

export interface PodLogResult {
  namespace: string;
  pod: string;
  container: string;
  previous: boolean;
  content: string;
  truncated: boolean;
  lineCount: number;
  fetchedAt: string;
}

export interface ServiceSummary {
  name: string;
  namespace: string;
  type: string;
  clusterIp: string;
  externalIps: string[];
  ports: string[];
  selector?: Record<string, string>;
  readyEndpoints: number;
  notReadyEndpoints: number;
  creationTimestamp: string;
}

export interface EndpointAddressItem {
  ip: string;
  nodeName?: string;
  target?: string;
  ready: boolean;
}

export interface EndpointsDetail {
  name: string;
  namespace: string;
  addresses: EndpointAddressItem[];
  ports: string[];
}

export interface IngressRuleSummary {
  host: string;
  path: string;
  pathType: string;
  backend: string;
  servicePort: string;
}

export interface IngressSummary {
  name: string;
  namespace: string;
  ingressClass: string;
  hosts: string[];
  tls: boolean;
  rules: IngressRuleSummary[];
  addresses: string[];
  creationTimestamp: string;
}

export interface ConfigMapSummary {
  name: string;
  namespace: string;
  keyCount: number;
  keys: string[];
  immutable?: boolean;
  creationTimestamp: string;
}

export interface ConfigMapDetail {
  name: string;
  namespace: string;
  data: Record<string, string>;
  labels?: Record<string, string>;
  immutable?: boolean;
  resourceVersion: string;
  creationTimestamp: string;
}

export interface SecretSummary {
  name: string;
  namespace: string;
  type: string;
  keyCount: number;
  keys: string[];
  immutable?: boolean;
  tlsCertExpiry?: string;
  tlsDaysRemaining?: number;
  tlsExpired?: boolean;
  tlsSubject?: string;
  tlsDnsNames?: string[];
  creationTimestamp: string;
}

export interface SecretDetail {
  name: string;
  namespace: string;
  type: string;
  data: Record<string, string>;
  immutable?: boolean;
  tlsCertExpiry?: string;
  tlsDaysRemaining?: number;
  tlsExpired?: boolean;
  tlsSubject?: string;
  tlsDnsNames?: string[];
  creationTimestamp: string;
}

export interface PodFileEntry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  linkTarget?: string;
  mode: string;
  owner: string;
  group: string;
  size: number;
  modTime: string;
}

export interface PodFileListResult {
  path: string;
  user?: string;
  entries: PodFileEntry[];
  showHidden: boolean;
}

export interface PodFileReadResult {
  path: string;
  size: number;
  contentBase64: string;
  isBinary: boolean;
  truncated: boolean;
  textPreview?: string;
}

export interface PVCSummary {
  name: string;
  namespace: string;
  status: string;
  volume: string;
  capacity: string;
  accessModes: string[];
  storageClass: string;
  creationTimestamp: string;
}

export interface PVSummary {
  name: string;
  status: string;
  capacity: string;
  accessModes: string[];
  reclaimPolicy: string;
  storageClass: string;
  claimRef: string;
  creationTimestamp: string;
}

export interface StorageClassSummary {
  name: string;
  provisioner: string;
  reclaimPolicy: string;
  volumeBindingMode: string;
  allowVolumeExpansion: boolean;
  isDefault: boolean;
  creationTimestamp: string;
}

export interface ClusterOverview {
  version: {
    major: string;
    minor: string;
    gitVersion: string;
    platform: string;
  };
  namespace: string;
  metricsAvailable: boolean;
  nodeCounts: {
    total: number;
    ready: number;
    notReady: number;
    unschedulable: number;
  };
  namespaceCount: number;
  podCounts: {
    total: number;
    running: number;
    pending: number;
    succeeded: number;
    failed: number;
    abnormal: number;
  };
  workloadCounts: {
    deployments: number;
    deploymentsReady: number;
    statefulSets: number;
    daemonSets: number;
  };
  warningCount: number;
  nodes: NodeSummary[];
  recentEvents: EventItem[];
  partialErrors?: string[];
}

export interface ReplicaSetRevision {
  revision: number;
  name: string;
  images: string[];
  replicas: number;
  readyReplicas: number;
  creationTimestamp: string;
}

export interface ResourceManifestResult {
  kind: string;
  namespace?: string;
  name: string;
  resourceVersion?: string;
  yaml: string;
  masked?: boolean;
  raw?: Record<string, unknown>;
}

// --- Sprint 2: Exec, Port-Forward, CRD & Helm ---

export interface ExecSessionInfo {
  sessionId: string;
  namespace: string;
  pod: string;
  container?: string;
}

export interface ExecChunk {
  seq: number;
  stream: string;
  data: string;
}

export interface ExecPollResult {
  sessionId: string;
  chunks: ExecChunk[];
  lastSeq: number;
  closed: boolean;
  error?: string;
}

export interface PortForwardInfo {
  id: string;
  namespace: string;
  pod: string;
  serviceName?: string;
  localAddress: string;
  localPort: number;
  remotePort: number;
  activeConnections: number;
  bytesIn: number;
  bytesOut: number;
  startedAt: string;
}

export interface CRDSummary {
  name: string;
  group: string;
  kind: string;
  plural: string;
  scope: string;
  version: string;
  versions: string[];
  creationTimestamp: string;
}

export interface CustomResourceItem {
  name: string;
  namespace?: string;
  kind: string;
  apiVersion: string;
  statusSummary?: string;
  creationTimestamp: string;
}

export interface HelmReleaseSummary {
  name: string;
  namespace: string;
  revision: number;
  revisionCount: number;
  status: string;
  chart: string;
  chartVersion: string;
  appVersion: string;
  description?: string;
  lastDeployed?: string;
}

export interface HelmRevisionItem {
  revision: number;
  status: string;
  chart: string;
  appVersion: string;
  description?: string;
  lastDeployed?: string;
}

export interface HelmResourceRef {
  apiVersion: string;
  kind: string;
  namespace?: string;
  name: string;
}

export interface HelmReleaseDetail extends HelmReleaseSummary {
  notes?: string;
  valuesYaml: string;
  revisions: HelmRevisionItem[];
  resources: HelmResourceRef[];
}

export interface HPASummary {
  name: string;
  namespace: string;
  targetRef: string;
  minReplicas: number;
  maxReplicas: number;
  currentReplicas: number;
  desiredReplicas: number;
  cpuTargetUtilization?: number;
  memoryTargetUtilization?: number;
  metricsSummary?: string;
  creationTimestamp: string;
}

export interface HPAUpdateItem {
  namespace: string;
  name: string;
  minReplicas?: number;
  maxReplicas?: number;
  cpuTargetUtilization?: number;
  memoryTargetUtilization?: number;
}

export interface BatchWorkloadImageItem {
  kind: string;
  namespace: string;
  name: string;
  container?: string;
  image: string;
}

export interface BatchItemResult {
  kind?: string;
  namespace: string;
  name: string;
  success: boolean;
  message?: string;
  detail?: unknown;
}

export interface BatchOperationResult {
  total: number;
  succeeded: number;
  failed: number;
  results: BatchItemResult[];
}

export interface NetworkPolicySummary {
  name: string;
  namespace: string;
  podSelector: string;
  policyTypes: string[];
  ingressRules: number;
  egressRules: number;
  creationTimestamp: string;
}

export interface ResourceQuotaSummary {
  name: string;
  namespace: string;
  hard: Record<string, string>;
  used: Record<string, string>;
  creationTimestamp: string;
}

export interface RBACItem {
  kind: string;
  name: string;
  namespace?: string;
  roleRef?: string;
  ruleCount?: number;
  subjectCount?: number;
  creationTimestamp: string;
}
