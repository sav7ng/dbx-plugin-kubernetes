package k8s

type VersionInfo struct {
	Major      string `json:"major"`
	Minor      string `json:"minor"`
	GitVersion string `json:"gitVersion"`
	Platform   string `json:"platform"`
}

type K8sStatus struct {
	Status  string `json:"status"`
	Message string `json:"message"`
	Reason  string `json:"reason"`
	Code    int    `json:"code"`
}

type ClusterStatus struct {
	Connected        bool   `json:"connected"`
	ServerURL        string `json:"serverUrl"`
	AuthMode         string `json:"authMode"`
	ContextName      string `json:"contextName,omitempty"`
	DefaultNamespace string `json:"defaultNamespace,omitempty"`
	GitVersion       string `json:"gitVersion,omitempty"`
	Platform         string `json:"platform,omitempty"`
	MetricsAvailable bool   `json:"metricsAvailable"`
	ConnectedAt      string `json:"connectedAt,omitempty"`
}

type RBACCheckItem struct {
	Resource string `json:"resource"`
	Verb     string `json:"verb"`
	Allowed  bool   `json:"allowed"`
	Reason   string `json:"reason,omitempty"`
}

type NodeSummary struct {
	Name              string            `json:"name"`
	Status            string            `json:"status"` // Ready | NotReady | Unknown
	Roles             []string          `json:"roles"`
	Unschedulable     bool              `json:"unschedulable"`
	KubeletVersion    string            `json:"kubeletVersion"`
	OSImage           string            `json:"osImage"`
	ContainerRuntime  string            `json:"containerRuntime"`
	InternalIP        string            `json:"internalIp"`
	CPUCapacity       string            `json:"cpuCapacity"`
	CPUAllocatable    string            `json:"cpuAllocatable"`
	CPUUsageMilli     int64             `json:"cpuUsageMilli,omitempty"`
	CPUAllocMilli     int64             `json:"cpuAllocMilli"`
	MemCapacity       string            `json:"memCapacity"`
	MemAllocatable    string            `json:"memAllocatable"`
	MemUsageBytes     int64             `json:"memUsageBytes,omitempty"`
	MemAllocBytes     int64             `json:"memAllocBytes"`
	PodCount          int               `json:"podCount"`
	PodAllocatable    int               `json:"podAllocatable"`
	MetricsAvailable  bool              `json:"metricsAvailable"`
	Labels            map[string]string `json:"labels,omitempty"`
	Taints            []string          `json:"taints,omitempty"`
	CreationTimestamp string            `json:"creationTimestamp"`
}

type NamespaceSummary struct {
	Name              string            `json:"name"`
	Status            string            `json:"status"`
	Labels            map[string]string `json:"labels,omitempty"`
	CreationTimestamp string            `json:"creationTimestamp"`
}

type EventItem struct {
	Namespace     string `json:"namespace"`
	Name          string `json:"name"`
	Type          string `json:"type"` // Normal | Warning
	Reason        string `json:"reason"`
	Message       string `json:"message"`
	Count         int    `json:"count"`
	ObjectKind    string `json:"objectKind"`
	ObjectName    string `json:"objectName"`
	Source        string `json:"source"`
	FirstSeen     string `json:"firstSeen"`
	LastTimestamp string `json:"lastTimestamp"`
}

type WorkloadContainerImage struct {
	Name  string `json:"name"`
	Image string `json:"image"`
}

type WorkloadSummary struct {
	Kind              string                   `json:"kind"` // Deployment | StatefulSet | DaemonSet | Job | CronJob
	Name              string                   `json:"name"`
	Namespace         string                   `json:"namespace"`
	Desired           int                      `json:"desired"`
	Ready             int                      `json:"ready"`
	Available         int                      `json:"available"`
	Updated           int                      `json:"updated"`
	Status            string                   `json:"status"` // Healthy | Progressing | Degraded | Suspended | Completed | Failed
	Images            []string                 `json:"images"`
	Containers        []WorkloadContainerImage `json:"containers,omitempty"`
	Schedule          string                   `json:"schedule,omitempty"`
	Suspend           bool                     `json:"suspend,omitempty"`
	LastScheduleTime  string                   `json:"lastScheduleTime,omitempty"`
	Active            int                      `json:"active,omitempty"`
	Succeeded         int                      `json:"succeeded,omitempty"`
	Failed            int                      `json:"failed,omitempty"`
	Selector          map[string]string        `json:"selector,omitempty"`
	Layer             string                   `json:"layer,omitempty"`
	Description       string                   `json:"description,omitempty"`
	Labels            map[string]string        `json:"labels,omitempty"`
	Annotations       map[string]string        `json:"annotations,omitempty"`
	CreationTimestamp string                   `json:"creationTimestamp"`
}

type PodConditionSummary struct {
	Type               string `json:"type"`
	Status             string `json:"status"`
	Reason             string `json:"reason,omitempty"`
	Message            string `json:"message,omitempty"`
	LastTransitionTime string `json:"lastTransitionTime,omitempty"`
}

type ContainerSummary struct {
	Name            string   `json:"name"`
	Image           string   `json:"image"`
	ImagePullPolicy string   `json:"imagePullPolicy,omitempty"`
	Ready           bool     `json:"ready"`
	RestartCount    int      `json:"restartCount"`
	State           string   `json:"state"`
	Reason          string   `json:"reason,omitempty"`
	Message         string   `json:"message,omitempty"`
	StartedAt       string   `json:"startedAt,omitempty"`
	CPUUsageMilli   int64    `json:"cpuUsageMilli,omitempty"`
	MemUsageBytes   int64    `json:"memUsageBytes,omitempty"`
	Ports           []string `json:"ports,omitempty"`
	Init            bool     `json:"init,omitempty"`
}

type EnvVarSummary struct {
	Name   string `json:"name"`
	Value  string `json:"value,omitempty"`
	Source string `json:"source,omitempty"`
}

type ContainerSpecDetail struct {
	Name         string          `json:"name"`
	Image        string          `json:"image"`
	Init         bool            `json:"init,omitempty"`
	CPURequest   string          `json:"cpuRequest,omitempty"`
	CPULimit     string          `json:"cpuLimit,omitempty"`
	MemRequest   string          `json:"memRequest,omitempty"`
	MemLimit     string          `json:"memLimit,omitempty"`
	Env          []EnvVarSummary `json:"env,omitempty"`
	Probes       []string        `json:"probes,omitempty"`
	VolumeMounts []string        `json:"volumeMounts,omitempty"`
}

type PodSummary struct {
	Name              string             `json:"name"`
	Namespace         string             `json:"namespace"`
	Phase             string             `json:"phase"`
	Status            string             `json:"status"` // Running | Pending | Succeeded | Failed | CrashLoopBackOff | ...
	ReadyContainers   int                `json:"readyContainers"`
	TotalContainers   int                `json:"totalContainers"`
	RestartCount      int                `json:"restartCount"`
	NodeName          string             `json:"nodeName"`
	PodIP             string             `json:"podIp"`
	HostIP            string             `json:"hostIp"`
	QOSClass          string                `json:"qosClass,omitempty"`
	OwnerKind         string                `json:"ownerKind,omitempty"`
	OwnerName         string                `json:"ownerName,omitempty"`
	Conditions        []PodConditionSummary `json:"conditions,omitempty"`
	CPUUsageMilli     int64                 `json:"cpuUsageMilli,omitempty"`
	MemUsageBytes     int64                 `json:"memUsageBytes,omitempty"`
	MetricsAvailable  bool                  `json:"metricsAvailable,omitempty"`
	Containers        []ContainerSummary    `json:"containers"`
	CreationTimestamp string                `json:"creationTimestamp"`
}

type PodListPage struct {
	Items              []PodSummary `json:"items"`
	ContinueToken      string       `json:"continueToken,omitempty"`
	RemainingItemCount int64        `json:"remainingItemCount,omitempty"`
	MetricsAvailable   bool         `json:"metricsAvailable"`
}

type WorkloadLogsResult struct {
	Kind      string   `json:"kind"`
	Namespace string   `json:"namespace"`
	Name      string   `json:"name"`
	Pods      []string `json:"pods"`
	Content   string   `json:"content"`
	Truncated bool     `json:"truncated"`
}

type NodeDrainResult struct {
	Node    string   `json:"node"`
	Evicted []string `json:"evicted"`
	Skipped []string `json:"skipped"`
	Errors  []string `json:"errors,omitempty"`
}

type PodLogResult struct {
	Namespace  string `json:"namespace"`
	Pod        string `json:"pod"`
	Container  string `json:"container"`
	Previous   bool   `json:"previous"`
	Content    string `json:"content"`
	Truncated  bool   `json:"truncated"`
	LineCount  int    `json:"lineCount"`
	FetchedAt  string `json:"fetchedAt"`
}

type ServiceSummary struct {
	Name              string            `json:"name"`
	Namespace         string            `json:"namespace"`
	Type              string            `json:"type"`
	ClusterIP         string            `json:"clusterIp"`
	ExternalIPs       []string          `json:"externalIps"`
	Ports             []string          `json:"ports"`
	Selector          map[string]string `json:"selector,omitempty"`
	ReadyEndpoints    int               `json:"readyEndpoints"`
	NotReadyEndpoints int               `json:"notReadyEndpoints"`
	CreationTimestamp string            `json:"creationTimestamp"`
}

type EndpointAddressItem struct {
	IP       string `json:"ip"`
	NodeName string `json:"nodeName,omitempty"`
	Target   string `json:"target,omitempty"`
	Ready    bool   `json:"ready"`
}

type EndpointsDetail struct {
	Name      string                `json:"name"`
	Namespace string                `json:"namespace"`
	Addresses []EndpointAddressItem `json:"addresses"`
	Ports     []string              `json:"ports"`
}

type IngressRuleSummary struct {
	Host        string `json:"host"`
	Path        string `json:"path"`
	PathType    string `json:"pathType"`
	Backend     string `json:"backend"`
	ServicePort string `json:"servicePort"`
}

type IngressSummary struct {
	Name              string               `json:"name"`
	Namespace         string               `json:"namespace"`
	IngressClass      string               `json:"ingressClass"`
	Hosts             []string             `json:"hosts"`
	TLS               bool                 `json:"tls"`
	Rules             []IngressRuleSummary `json:"rules"`
	Addresses         []string             `json:"addresses"`
	CreationTimestamp string               `json:"creationTimestamp"`
}

type ConfigMapSummary struct {
	Name              string   `json:"name"`
	Namespace         string   `json:"namespace"`
	KeyCount          int      `json:"keyCount"`
	Keys              []string `json:"keys"`
	Immutable         bool     `json:"immutable,omitempty"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type ConfigMapDetail struct {
	Name              string            `json:"name"`
	Namespace         string            `json:"namespace"`
	Data              map[string]string `json:"data"`
	Labels            map[string]string `json:"labels,omitempty"`
	Immutable         bool              `json:"immutable,omitempty"`
	ResourceVersion   string            `json:"resourceVersion"`
	CreationTimestamp string            `json:"creationTimestamp"`
}

type SecretSummary struct {
	Name              string   `json:"name"`
	Namespace         string   `json:"namespace"`
	Type              string   `json:"type"`
	KeyCount          int      `json:"keyCount"`
	Keys              []string `json:"keys"`
	Immutable         bool     `json:"immutable,omitempty"`
	TLSCertExpiry     string   `json:"tlsCertExpiry,omitempty"`
	TLSDaysRemaining  *int     `json:"tlsDaysRemaining,omitempty"`
	TLSExpired        bool     `json:"tlsExpired,omitempty"`
	TLSSubject        string   `json:"tlsSubject,omitempty"`
	TLSDNSNames       []string `json:"tlsDnsNames,omitempty"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type SecretDetail struct {
	Name              string            `json:"name"`
	Namespace         string            `json:"namespace"`
	Type              string            `json:"type"`
	Data              map[string]string `json:"data"` // base64 values (Workbench-only)
	Immutable         bool              `json:"immutable,omitempty"`
	TLSCertExpiry     string            `json:"tlsCertExpiry,omitempty"`
	TLSDaysRemaining  *int              `json:"tlsDaysRemaining,omitempty"`
	TLSExpired        bool              `json:"tlsExpired,omitempty"`
	TLSSubject        string            `json:"tlsSubject,omitempty"`
	TLSDNSNames       []string          `json:"tlsDnsNames,omitempty"`
	CreationTimestamp string            `json:"creationTimestamp"`
}

// --- Container File Browser Models (Workbench-only) ---

type PodFileEntry struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	IsDir      bool   `json:"isDir"`
	IsSymlink  bool   `json:"isSymlink"`
	LinkTarget string `json:"linkTarget,omitempty"`
	Mode       string `json:"mode"`
	Owner      string `json:"owner"`
	Group      string `json:"group"`
	Size       int64  `json:"size"`
	ModTime    string `json:"modTime"`
}

type PodFileListResult struct {
	Path       string         `json:"path"`
	User       string         `json:"user,omitempty"`
	Entries    []PodFileEntry `json:"entries"`
	ShowHidden bool           `json:"showHidden"`
}

type PodFileReadResult struct {
	Path          string `json:"path"`
	Size          int64  `json:"size"`
	ContentBase64 string `json:"contentBase64"`
	IsBinary      bool   `json:"isBinary"`
	Truncated     bool   `json:"truncated"`
	TextPreview   string `json:"textPreview,omitempty"`
}

type PVCSummary struct {
	Name              string   `json:"name"`
	Namespace         string   `json:"namespace"`
	Status            string   `json:"status"`
	Volume            string   `json:"volume"`
	Capacity          string   `json:"capacity"`
	AccessModes       []string `json:"accessModes"`
	StorageClass      string   `json:"storageClass"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type PVSummary struct {
	Name              string   `json:"name"`
	Status            string   `json:"status"`
	Capacity          string   `json:"capacity"`
	AccessModes       []string `json:"accessModes"`
	ReclaimPolicy     string   `json:"reclaimPolicy"`
	StorageClass      string   `json:"storageClass"`
	ClaimRef          string   `json:"claimRef"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type StorageClassSummary struct {
	Name                 string `json:"name"`
	Provisioner          string `json:"provisioner"`
	ReclaimPolicy        string `json:"reclaimPolicy"`
	VolumeBindingMode    string `json:"volumeBindingMode"`
	AllowVolumeExpansion bool   `json:"allowVolumeExpansion"`
	IsDefault            bool   `json:"isDefault"`
	CreationTimestamp    string `json:"creationTimestamp"`
}

type ClusterOverview struct {
	Version          VersionInfo  `json:"version"`
	Namespace        string       `json:"namespace"`
	MetricsAvailable bool         `json:"metricsAvailable"`
	NodeCounts       struct {
		Total         int `json:"total"`
		Ready         int `json:"ready"`
		NotReady      int `json:"notReady"`
		Unschedulable int `json:"unschedulable"`
	} `json:"nodeCounts"`
	NamespaceCount int `json:"namespaceCount"`
	PodCounts      struct {
		Total     int `json:"total"`
		Running   int `json:"running"`
		Pending   int `json:"pending"`
		Succeeded int `json:"succeeded"`
		Failed    int `json:"failed"`
		Abnormal  int `json:"abnormal"`
	} `json:"podCounts"`
	WorkloadCounts struct {
		Deployments      int `json:"deployments"`
		DeploymentsReady int `json:"deploymentsReady"`
		StatefulSets     int `json:"statefulSets"`
		DaemonSets       int `json:"daemonSets"`
	} `json:"workloadCounts"`
	WarningCount  int           `json:"warningCount"`
	Nodes         []NodeSummary `json:"nodes"`
	RecentEvents  []EventItem   `json:"recentEvents"`
	PartialErrors []string      `json:"partialErrors,omitempty"`
}

type ReplicaSetRevision struct {
	Revision          int64    `json:"revision"`
	Name              string   `json:"name"`
	Images            []string `json:"images"`
	Replicas          int      `json:"replicas"`
	ReadyReplicas     int      `json:"readyReplicas"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type ResourceManifestResult struct {
	Kind            string         `json:"kind"`
	Namespace       string         `json:"namespace,omitempty"`
	Name            string         `json:"name"`
	ResourceVersion string         `json:"resourceVersion,omitempty"`
	YAML            string         `json:"yaml"`
	Masked          bool           `json:"masked,omitempty"`
	Raw             map[string]any `json:"raw,omitempty"`
}

// --- Sprint 2: CRD & Helm v3 Read-Only Models ---

type CRDSummary struct {
	Name              string   `json:"name"`
	Group             string   `json:"group"`
	Kind              string   `json:"kind"`
	Plural            string   `json:"plural"`
	Scope             string   `json:"scope"` // Namespaced | Cluster
	Version           string   `json:"version"`
	Versions          []string `json:"versions"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type CustomResourceItem struct {
	Name              string `json:"name"`
	Namespace         string `json:"namespace,omitempty"`
	Kind              string `json:"kind"`
	APIVersion        string `json:"apiVersion"`
	StatusSummary     string `json:"statusSummary,omitempty"`
	CreationTimestamp string `json:"creationTimestamp"`
}

type HelmReleaseSummary struct {
	Name          string `json:"name"`
	Namespace     string `json:"namespace"`
	Revision      int    `json:"revision"`
	RevisionCount int    `json:"revisionCount"`
	Status        string `json:"status"`
	Chart         string `json:"chart"`
	ChartVersion  string `json:"chartVersion"`
	AppVersion    string `json:"appVersion"`
	Description   string `json:"description,omitempty"`
	LastDeployed  string `json:"lastDeployed,omitempty"`
}

type HelmRevisionItem struct {
	Revision     int    `json:"revision"`
	Status       string `json:"status"`
	Chart        string `json:"chart"`
	AppVersion   string `json:"appVersion"`
	Description  string `json:"description,omitempty"`
	LastDeployed string `json:"lastDeployed,omitempty"`
}

type HelmResourceRef struct {
	APIVersion string `json:"apiVersion"`
	Kind       string `json:"kind"`
	Namespace  string `json:"namespace,omitempty"`
	Name       string `json:"name"`
}

type HelmReleaseDetail struct {
	HelmReleaseSummary
	Notes      string             `json:"notes,omitempty"`
	ValuesYAML string             `json:"valuesYaml"`
	Revisions  []HelmRevisionItem `json:"revisions"`
	Resources  []HelmResourceRef  `json:"resources"`
}

// --- Governance & Autoscaling Models ---

type HPASummary struct {
	Name                    string `json:"name"`
	Namespace               string `json:"namespace"`
	TargetRef               string `json:"targetRef"`
	MinReplicas             int    `json:"minReplicas"`
	MaxReplicas             int    `json:"maxReplicas"`
	CurrentReplicas         int    `json:"currentReplicas"`
	DesiredReplicas         int    `json:"desiredReplicas"`
	CPUTargetUtilization    *int   `json:"cpuTargetUtilization,omitempty"`
	MemoryTargetUtilization *int   `json:"memoryTargetUtilization,omitempty"`
	MetricsSummary          string `json:"metricsSummary,omitempty"`
	CreationTimestamp       string `json:"creationTimestamp"`
}

type HPAUpdateItem struct {
	Namespace               string `json:"namespace"`
	Name                    string `json:"name"`
	MinReplicas             *int   `json:"minReplicas,omitempty"`
	MaxReplicas             *int   `json:"maxReplicas,omitempty"`
	CPUTargetUtilization    *int   `json:"cpuTargetUtilization,omitempty"`
	MemoryTargetUtilization *int   `json:"memoryTargetUtilization,omitempty"`
}

type BatchWorkloadImageItem struct {
	Kind      string `json:"kind"`
	Namespace string `json:"namespace"`
	Name      string `json:"name"`
	Container string `json:"container,omitempty"`
	Image     string `json:"image"`
}

type BatchItemResult struct {
	Kind      string `json:"kind,omitempty"`
	Namespace string `json:"namespace"`
	Name      string `json:"name"`
	Success   bool   `json:"success"`
	Message   string `json:"message,omitempty"`
	Detail    any    `json:"detail,omitempty"`
}

type BatchOperationResult struct {
	Total     int               `json:"total"`
	Succeeded int               `json:"succeeded"`
	Failed    int               `json:"failed"`
	Results   []BatchItemResult `json:"results"`
}

type NetworkPolicySummary struct {
	Name              string   `json:"name"`
	Namespace         string   `json:"namespace"`
	PodSelector       string   `json:"podSelector"`
	PolicyTypes       []string `json:"policyTypes"`
	IngressRules      int      `json:"ingressRules"`
	EgressRules       int      `json:"egressRules"`
	CreationTimestamp string   `json:"creationTimestamp"`
}

type ResourceQuotaSummary struct {
	Name              string            `json:"name"`
	Namespace         string            `json:"namespace"`
	Hard              map[string]string `json:"hard"`
	Used              map[string]string `json:"used"`
	CreationTimestamp string            `json:"creationTimestamp"`
}

type RBACItem struct {
	Kind              string `json:"kind"` // ServiceAccount | Role | ClusterRole | RoleBinding | ClusterRoleBinding
	Name              string `json:"name"`
	Namespace         string `json:"namespace,omitempty"`
	RoleRef           string `json:"roleRef,omitempty"`
	RuleCount         int    `json:"ruleCount,omitempty"`
	SubjectCount      int    `json:"subjectCount,omitempty"`
	CreationTimestamp string `json:"creationTimestamp"`
}
