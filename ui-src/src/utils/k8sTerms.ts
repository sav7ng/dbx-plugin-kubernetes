export interface K8sTermInfo {
  raw: string;
  zh: string;
  en: string;
  descZh: string;
  descEn: string;
  color?: string;
}

function makeFallback(raw: string, color?: string): K8sTermInfo {
  return {
    raw,
    zh: raw,
    en: raw,
    descZh: '',
    descEn: '',
    color,
  };
}

export function formatTermLabel(info: K8sTermInfo, isEn: boolean): string {
  return isEn ? info.en : info.zh;
}

export function formatTermTooltip(info: K8sTermInfo, isEn: boolean): string {
  const desc = isEn ? info.descEn : info.descZh;
  if (!desc) {
    return !isEn && info.zh !== info.raw ? info.raw : '';
  }
  if (!isEn && info.raw && info.raw !== info.zh) {
    return `${info.raw} · ${desc}`;
  }
  return desc;
}

const STATUS_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Ready: {
    zh: '就绪',
    en: 'Ready',
    descZh: '资源或节点已就绪，可正常承载流量或调度',
    descEn: 'Resource or node is healthy and ready to serve traffic or schedule Pods',
    color: 'success',
  },
  Running: {
    zh: '运行中',
    en: 'Running',
    descZh: 'Pod 已绑定到节点，至少一个容器正在运行',
    descEn: 'Pod is bound to a node and containers are running',
    color: 'success',
  },
  running: {
    zh: '运行中',
    en: 'Running',
    descZh: '容器进程正在正常运行',
    descEn: 'Container process is actively running',
    color: 'success',
  },
  Healthy: {
    zh: '健康',
    en: 'Healthy',
    descZh: '所有期望副本均已就绪并正常运行',
    descEn: 'All desired replicas are ready and healthy',
    color: 'success',
  },
  Active: {
    zh: '正常',
    en: 'Active',
    descZh: '资源处于活跃可用状态',
    descEn: 'Resource is active and available',
    color: 'success',
  },
  Bound: {
    zh: '已绑定',
    en: 'Bound',
    descZh: '存储卷与存储声明已成功绑定',
    descEn: 'Volume is bound to a PersistentVolumeClaim',
    color: 'success',
  },
  Available: {
    zh: '可用',
    en: 'Available',
    descZh: '资源空闲，可被新的声明绑定或使用',
    descEn: 'Resource is free and available to be bound',
    color: 'success',
  },
  Completed: {
    zh: '已完成',
    en: 'Completed',
    descZh: '容器或任务已正常执行结束并退出（退出码 0）',
    descEn: 'Container or Job finished execution cleanly (exit code 0)',
    color: 'success',
  },
  Succeeded: {
    zh: '已成功',
    en: 'Succeeded',
    descZh: '所有容器均已成功终止且不再重启',
    descEn: 'All containers terminated with success and will not restart',
    color: 'success',
  },
  Progressing: {
    zh: '发布中',
    en: 'Progressing',
    descZh: '工作负载正在滚动更新、创建副本或扩缩容',
    descEn: 'Workload is rolling out updates or scaling replicas',
    color: 'processing',
  },
  Pending: {
    zh: '等待中',
    en: 'Pending',
    descZh: '正在等待调度到合适节点，或正在拉取镜像',
    descEn: 'Waiting to be scheduled onto a node or downloading container images',
    color: 'warning',
  },
  ContainerCreating: {
    zh: '创建容器中',
    en: 'ContainerCreating',
    descZh: '节点正在拉取镜像、挂载卷并启动容器',
    descEn: 'Node is pulling images, mounting volumes, and starting the container',
    color: 'processing',
  },
  PodInitializing: {
    zh: '初始化中',
    en: 'PodInitializing',
    descZh: 'Init 初始化容器正在按顺序执行',
    descEn: 'Init containers are executing before main containers start',
    color: 'processing',
  },
  waiting: {
    zh: '等待中',
    en: 'Waiting',
    descZh: '容器尚未开始运行，处于等待启动阶段',
    descEn: 'Container is waiting to start',
    color: 'warning',
  },
  Suspended: {
    zh: '已暂停',
    en: 'Suspended',
    descZh: '定时调度或控制器已挂起，不再触发新任务',
    descEn: 'Schedule or controller execution is paused',
    color: 'default',
  },
  Cordoned: {
    zh: '已隔离',
    en: 'Cordoned',
    descZh: '节点禁止调度新 Pod（Unschedulable），现有 Pod 不受影响',
    descEn: 'Node is marked unschedulable for new Pods; existing Pods keep running',
    color: 'warning',
  },
  Terminating: {
    zh: '终止中',
    en: 'Terminating',
    descZh: '资源正在执行优雅关闭并回收底层对象',
    descEn: 'Resource is gracefully shutting down and being removed',
    color: 'warning',
  },
  Released: {
    zh: '已释放',
    en: 'Released',
    descZh: '关联 PVC 已删除，但底层存储卷尚未被回收',
    descEn: 'Claim was deleted, but the underlying volume is not yet reclaimed',
    color: 'warning',
  },
  Degraded: {
    zh: '降级',
    en: 'Degraded',
    descZh: '当前就绪副本数少于期望副本数，服务存在缺口',
    descEn: 'Ready replicas are fewer than desired replicas',
    color: 'error',
  },
  NotReady: {
    zh: '未就绪',
    en: 'NotReady',
    descZh: '节点失联或容器未通过就绪探针检查，暂不承载流量',
    descEn: 'Node is unreachable or container failed readiness probe',
    color: 'error',
  },
  Failed: {
    zh: '失败',
    en: 'Failed',
    descZh: '至少一个容器异常退出（非 0 退出码）或任务失败',
    descEn: 'At least one container terminated with a non-zero exit code',
    color: 'error',
  },
  Lost: {
    zh: '已丢失',
    en: 'Lost',
    descZh: '底层持久卷已丢失或无法访问',
    descEn: 'Underlying persistent volume has been lost',
    color: 'error',
  },
  Evicted: {
    zh: '已驱逐',
    en: 'Evicted',
    descZh: '因节点磁盘/内存压力或维护操作，Pod 已被驱逐',
    descEn: 'Pod was evicted due to node resource pressure or maintenance',
    color: 'error',
  },
  CrashLoopBackOff: {
    zh: '反复崩溃',
    en: 'CrashLoopBackOff',
    descZh: '容器启动后持续崩溃退出，Kubelet 正在指数退避重启，建议查看日志',
    descEn: 'Container repeatedly crashes after starting; kubelet is backing off restarts',
    color: 'error',
  },
  ImagePullBackOff: {
    zh: '镜像拉取失败',
    en: 'ImagePullBackOff',
    descZh: '多次拉取镜像失败并进入退避等待，请检查镜像地址、网络或拉取密钥',
    descEn: 'Repeated image pull failures; check image name, tag, network, or imagePullSecrets',
    color: 'error',
  },
  ErrImagePull: {
    zh: '镜像拉取错误',
    en: 'ErrImagePull',
    descZh: '无法从镜像仓库拉取指定镜像',
    descEn: 'Failed to pull the specified container image from registry',
    color: 'error',
  },
  InvalidImageName: {
    zh: '镜像名无效',
    en: 'InvalidImageName',
    descZh: '容器配置的镜像名称格式不合法',
    descEn: 'Container image name could not be parsed',
    color: 'error',
  },
  OOMKilled: {
    zh: '内存溢出终止',
    en: 'OOMKilled',
    descZh: '容器内存占用超出 Limit 限制，被内核 OOM Killer 强制终止（退出码 137）',
    descEn: 'Container exceeded its memory limit and was killed by the OS kernel (exit 137)',
    color: 'error',
  },
  CreateContainerConfigError: {
    zh: '容器配置错误',
    en: 'CreateContainerConfigError',
    descZh: '挂载的 ConfigMap 或 Secret 缺失，导致容器无法创建',
    descEn: 'Referenced ConfigMap or Secret is missing or invalid',
    color: 'error',
  },
  CreateContainerError: {
    zh: '容器创建失败',
    en: 'CreateContainerError',
    descZh: '容器运行时创建容器失败，请检查挂载路径与启动命令',
    descEn: 'Container runtime failed to create container',
    color: 'error',
  },
  RunContainerError: {
    zh: '容器启动失败',
    en: 'RunContainerError',
    descZh: '容器进程启动失败，请检查入口命令（Command/Args）或权限',
    descEn: 'Container process failed to start',
    color: 'error',
  },
  Error: {
    zh: '错误',
    en: 'Error',
    descZh: '容器异常退出，请查看日志与事件排查原因',
    descEn: 'Container exited with an error',
    color: 'error',
  },
  terminated: {
    zh: '已终止',
    en: 'Terminated',
    descZh: '容器进程已停止运行',
    descEn: 'Container process has terminated',
    color: 'default',
  },
  Warning: {
    zh: '告警',
    en: 'Warning',
    descZh: '集群或资源发生异常、重试或潜在风险事件',
    descEn: 'Abnormal condition, retry, or potential risk event',
    color: 'warning',
  },
  Normal: {
    zh: '常规',
    en: 'Normal',
    descZh: '正常的资源调度与生命周期状态变更事件',
    descEn: 'Normal resource scheduling or lifecycle event',
    color: 'blue',
  },
  Unknown: {
    zh: '未知',
    en: 'Unknown',
    descZh: '无法获取资源状态，常见于节点通信异常',
    descEn: 'State could not be determined, typically due to node communication loss',
    color: 'default',
  },
  // Helm release statuses
  deployed: {
    zh: '已部署',
    en: 'Deployed',
    descZh: 'Helm Release 当前版本已成功部署到集群',
    descEn: 'Helm release is successfully deployed',
    color: 'success',
  },
  failed: {
    zh: '部署失败',
    en: 'Failed',
    descZh: 'Helm Release 最近一次安装或升级执行失败',
    descEn: 'Last Helm install or upgrade failed',
    color: 'error',
  },
  superseded: {
    zh: '已被替代',
    en: 'Superseded',
    descZh: '历史发布版本，已被更新的 Revision 替代',
    descEn: 'Historical release revision superseded by a newer one',
    color: 'default',
  },
  uninstalled: {
    zh: '已卸载',
    en: 'Uninstalled',
    descZh: 'Helm Release 已从集群中卸载',
    descEn: 'Helm release has been uninstalled',
    color: 'default',
  },
  uninstalling: {
    zh: '卸载中',
    en: 'Uninstalling',
    descZh: '正在执行 Helm 卸载操作',
    descEn: 'Helm uninstall operation is in progress',
    color: 'warning',
  },
  'pending-install': {
    zh: '安装中',
    en: 'Pending Install',
    descZh: 'Helm Release 正在首次安装',
    descEn: 'Helm install operation is in progress',
    color: 'processing',
  },
  'pending-upgrade': {
    zh: '升级中',
    en: 'Pending Upgrade',
    descZh: 'Helm Release 正在升级版本',
    descEn: 'Helm upgrade operation is in progress',
    color: 'processing',
  },
  'pending-rollback': {
    zh: '回滚中',
    en: 'Pending Rollback',
    descZh: 'Helm Release 正在回滚到历史版本',
    descEn: 'Helm rollback operation is in progress',
    color: 'processing',
  },
  // Connection status
  Idle: {
    zh: '未连接',
    en: 'Idle',
    descZh: '尚未建立当前会话连接，点击卡片即可连接',
    descEn: 'Not yet connected in this session; click to connect',
    color: 'default',
  },
};

export function describeStatus(raw?: string): K8sTermInfo {
  const key = (raw || 'Unknown').trim() || 'Unknown';
  const exact = STATUS_MAP[key];
  if (exact) {
    return { raw: key, ...exact };
  }
  if (key.startsWith('Init:')) {
    const suffix = key.slice(5);
    if (/^\d+\/\d+$/.test(suffix)) {
      return {
        raw: key,
        zh: `初始化 ${suffix}`,
        en: key,
        descZh: `Init 初始化容器进度 ${suffix}，全部完成后启动主容器`,
        descEn: `Init container progress ${suffix} before main containers start`,
        color: 'processing',
      };
    }
    const inner = STATUS_MAP[suffix];
    return {
      raw: key,
      zh: inner ? `初始化·${inner.zh}` : `初始化异常 (${suffix})`,
      en: key,
      descZh: inner ? `Init 初始化容器：${inner.descZh}` : `Init 初始化容器状态：${suffix}`,
      descEn: inner ? `Init container: ${inner.descEn}` : `Init container status: ${suffix}`,
      color: inner?.color || 'error',
    };
  }
  if (key.startsWith('Signal:') || key.startsWith('ExitCode:')) {
    return {
      raw: key,
      zh: key.startsWith('Signal:') ? `信号终止 (${key.slice(7)})` : `异常退出 (${key.slice(9)})`,
      en: key,
      descZh: '容器因收到系统信号或返回非 0 退出码而终止',
      descEn: 'Container terminated with signal or non-zero exit code',
      color: 'error',
    };
  }
  return makeFallback(key, 'default');
}

const NODE_ROLE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  'control-plane': {
    zh: '控制面',
    en: 'control-plane',
    descZh: '运行 API Server、Scheduler、Controller Manager 等集群控制组件',
    descEn: 'Runs Kubernetes control-plane components (API server, scheduler, controllers)',
    color: 'blue',
  },
  master: {
    zh: '主节点',
    en: 'master',
    descZh: '集群控制面主节点（旧版标签，等同 control-plane）',
    descEn: 'Legacy control-plane node role label',
    color: 'blue',
  },
  worker: {
    zh: '工作节点',
    en: 'worker',
    descZh: '承载业务工作负载与容器组（Pod）的计算节点',
    descEn: 'Compute node that runs application workloads and Pods',
  },
  etcd: {
    zh: 'Etcd 节点',
    en: 'etcd',
    descZh: '运行集群分布式键值存储 Etcd 的节点',
    descEn: 'Hosts the cluster etcd key-value datastore',
    color: 'purple',
  },
  ingress: {
    zh: '网关节点',
    en: 'ingress',
    descZh: '专门承载外部入口流量（Ingress Controller）的边缘节点',
    descEn: 'Dedicated node for Ingress controller traffic',
    color: 'cyan',
  },
};

export function describeNodeRole(raw: string): K8sTermInfo {
  const key = raw.trim();
  const hit = NODE_ROLE_MAP[key.toLowerCase()];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const NODE_CONDITION_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Ready: {
    zh: '节点就绪',
    en: 'Ready',
    descZh: 'Kubelet 健康且可接受新 Pod 调度（True 为正常）',
    descEn: 'Node kubelet is healthy and ready to accept Pods (True is healthy)',
  },
  MemoryPressure: {
    zh: '内存压力',
    en: 'MemoryPressure',
    descZh: '节点可用内存是否处于紧张状态（False 为正常，True 将触发驱逐）',
    descEn: 'Whether node memory is critically low (False is healthy)',
  },
  DiskPressure: {
    zh: '磁盘压力',
    en: 'DiskPressure',
    descZh: '节点可用磁盘空间或 inode 是否不足（False 为正常）',
    descEn: 'Whether node disk capacity or inodes are low (False is healthy)',
  },
  PIDPressure: {
    zh: '进程数压力',
    en: 'PIDPressure',
    descZh: '节点当前进程数是否接近上限（False 为正常）',
    descEn: 'Whether too many processes are running on the node (False is healthy)',
  },
  NetworkUnavailable: {
    zh: '网络不可用',
    en: 'NetworkUnavailable',
    descZh: '节点容器网络配置是否尚未就绪（False 为正常）',
    descEn: 'Whether node network is not properly configured (False is healthy)',
  },
  KernelDeadlock: {
    zh: '内核死锁',
    en: 'KernelDeadlock',
    descZh: '节点是否检测到不可恢复的内核死锁（False 为正常）',
    descEn: 'Whether the node detected a permanent kernel deadlock (False is healthy)',
  },
  ReadonlyFilesystem: {
    zh: '只读文件系统',
    en: 'ReadonlyFilesystem',
    descZh: '节点根文件系统是否意外变为只读（False 为正常）',
    descEn: 'Whether the node filesystem unexpectedly became read-only (False is healthy)',
  },
};

export function describeNodeCondition(raw: string): K8sTermInfo {
  const hit = NODE_CONDITION_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}

export function isNodeConditionHealthy(type: string, status: string): boolean {
  if (type === 'Ready') return status === 'True';
  return status === 'False';
}

const POD_CONDITION_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  PodScheduled: {
    zh: '已调度到节点',
    en: 'PodScheduled',
    descZh: '调度器已为该 Pod 选定目标运行节点',
    descEn: 'Scheduler has assigned the Pod to a node',
  },
  PodReadyToStartContainers: {
    zh: '沙箱就绪',
    en: 'PodReadyToStartContainers',
    descZh: 'Pod 网络与容器沙箱环境已创建完成',
    descEn: 'Pod sandbox and networking are configured',
  },
  Initialized: {
    zh: '初始化完成',
    en: 'Initialized',
    descZh: '所有 Init 初始化容器均已成功运行完毕',
    descEn: 'All Init containers completed successfully',
  },
  ContainersReady: {
    zh: '容器全部就绪',
    en: 'ContainersReady',
    descZh: 'Pod 内所有主容器均已通过就绪探针检查',
    descEn: 'All containers in the Pod are ready',
  },
  Ready: {
    zh: 'Pod 就绪',
    en: 'Ready',
    descZh: 'Pod 已可接收 Service 转发的业务流量',
    descEn: 'Pod is able to serve requests and added to matching Service endpoints',
  },
  DisruptionTarget: {
    zh: '待驱逐目标',
    en: 'DisruptionTarget',
    descZh: 'Pod 即将因抢占、驱逐或垃圾回收而被终止',
    descEn: 'Pod is about to be terminated due to disruption (eviction/preemption)',
  },
};

export function describePodCondition(raw: string): K8sTermInfo {
  const hit = POD_CONDITION_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}

const TAINT_EFFECT_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  NoSchedule: {
    zh: '禁止调度',
    en: 'NoSchedule',
    descZh: '不具备对应容忍（Toleration）的新 Pod 不会被调度到该节点',
    descEn: 'New Pods without matching toleration will not be scheduled onto this node',
  },
  PreferNoSchedule: {
    zh: '尽量不调度',
    en: 'PreferNoSchedule',
    descZh: '调度器会尽量避免将无容忍的 Pod 调度到此节点，但非强制',
    descEn: 'Scheduler tries to avoid placing non-tolerating Pods here (soft constraint)',
  },
  NoExecute: {
    zh: '禁止并驱逐',
    en: 'NoExecute',
    descZh: '既禁止新 Pod 调度，也会驱逐该节点上已运行但不具备容忍的 Pod',
    descEn: 'Prevents scheduling AND evicts existing Pods without matching toleration',
  },
};

export function describeTaintEffect(raw?: string): K8sTermInfo {
  const key = raw || '';
  const hit = TAINT_EFFECT_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const QOS_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Guaranteed: {
    zh: '最高保障 (Guaranteed)',
    en: 'Guaranteed',
    descZh: '所有容器均设置且满足 Requests == Limits，节点资源紧张时最后被驱逐',
    descEn: 'All containers set CPU/Memory requests equal to limits; lowest eviction priority',
    color: 'success',
  },
  Burstable: {
    zh: '弹性突发 (Burstable)',
    en: 'Burstable',
    descZh: '至少一个容器设置了 Requests 或 Limits，资源紧张时优先级居中',
    descEn: 'At least one container specifies requests or limits; medium eviction priority',
    color: 'blue',
  },
  BestEffort: {
    zh: '尽力而为 (BestEffort)',
    en: 'BestEffort',
    descZh: '未配置任何 CPU/内存 Requests 与 Limits，节点资源不足时最先被驱逐',
    descEn: 'No CPU/memory requests or limits set; first to be evicted under node pressure',
    color: 'warning',
  },
};

export function describeQoS(raw?: string): K8sTermInfo {
  const key = raw || '-';
  const hit = QOS_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const PULL_POLICY_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Always: {
    zh: '总是拉取',
    en: 'Always',
    descZh: '每次启动容器都会校验并拉取远程镜像',
    descEn: 'Always query the registry and pull image when starting the container',
  },
  IfNotPresent: {
    zh: '本地缺失时拉取',
    en: 'IfNotPresent',
    descZh: '优先使用节点本地已有镜像，不存在时才从仓库拉取',
    descEn: 'Pull image only if it is not already present locally on the node',
  },
  Never: {
    zh: '仅用本地镜像',
    en: 'Never',
    descZh: '仅使用节点本地已存在的镜像，不会尝试从仓库拉取',
    descEn: 'Never pull from registry; assume image already exists locally',
  },
};

export function describePullPolicy(raw?: string): K8sTermInfo {
  const key = raw || '';
  const hit = PULL_POLICY_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const SERVICE_TYPE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  ClusterIP: {
    zh: '集群内网',
    en: 'ClusterIP',
    descZh: '分配集群内部虚拟 IP，仅允许集群内部服务互相访问',
    descEn: 'Exposes the Service on an internal cluster IP reachable only inside the cluster',
    color: 'blue',
  },
  NodePort: {
    zh: '节点端口',
    en: 'NodePort',
    descZh: '在每个节点上开放静态端口（默认 30000-32767）供集群外部访问',
    descEn: 'Exposes the Service on each node IP at a static port',
    color: 'cyan',
  },
  LoadBalancer: {
    zh: '负载均衡',
    en: 'LoadBalancer',
    descZh: '对接云厂商负载均衡器（SLB/ELB）向外暴露公网或内网入口',
    descEn: 'Exposes the Service externally via a cloud provider load balancer',
    color: 'purple',
  },
  ExternalName: {
    zh: '外部域名映射',
    en: 'ExternalName',
    descZh: '通过 DNS CNAME 记录将服务映射到集群外部的指定域名',
    descEn: 'Maps the Service to an external DNS name via CNAME record',
    color: 'default',
  },
  Headless: {
    zh: '无头服务',
    en: 'Headless',
    descZh: 'ClusterIP 为 None，DNS 直接返回后端各 Pod IP（常用于 StatefulSet）',
    descEn: 'ClusterIP is None; DNS returns individual backend Pod IPs directly',
    color: 'geekblue',
  },
};

export function describeServiceType(raw: string): K8sTermInfo {
  const hit = SERVICE_TYPE_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}

const POLICY_TYPE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Ingress: {
    zh: '入站流量',
    en: 'Ingress',
    descZh: '控制允许访问匹配 Pod 的入站（流入）网络流量规则',
    descEn: 'Controls incoming traffic allowed to reach selected Pods',
    color: 'cyan',
  },
  Egress: {
    zh: '出站流量',
    en: 'Egress',
    descZh: '控制匹配 Pod 允许主动发起的出站（流出）网络流量规则',
    descEn: 'Controls outgoing traffic allowed from selected Pods',
    color: 'blue',
  },
};

export function describePolicyType(raw: string): K8sTermInfo {
  const hit = POLICY_TYPE_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw, 'cyan');
}

const ACCESS_MODE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  ReadWriteOnce: {
    zh: '单节点读写 (RWO)',
    en: 'ReadWriteOnce (RWO)',
    descZh: '存储卷仅可被单个节点以读写方式挂载（常见于云盘/块存储）',
    descEn: 'Volume can be mounted read-write by a single node',
  },
  ReadOnlyMany: {
    zh: '多节点只读 (ROX)',
    en: 'ReadOnlyMany (ROX)',
    descZh: '存储卷可同时被多个节点以只读方式挂载',
    descEn: 'Volume can be mounted read-only by many nodes',
  },
  ReadWriteMany: {
    zh: '多节点读写 (RWX)',
    en: 'ReadWriteMany (RWX)',
    descZh: '存储卷可同时被多个节点读写挂载（常见于 NFS/NAS 文件存储）',
    descEn: 'Volume can be mounted read-write by many nodes concurrently',
  },
  ReadWriteOncePod: {
    zh: '单 Pod 读写 (RWOP)',
    en: 'ReadWriteOncePod (RWOP)',
    descZh: '整个集群中仅允许单个 Pod 以读写方式独占挂载',
    descEn: 'Volume can be mounted read-write by only a single Pod across the cluster',
  },
};

export function describeAccessMode(raw: string): K8sTermInfo {
  const hit = ACCESS_MODE_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}

const RECLAIM_POLICY_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Retain: {
    zh: '保留数据',
    en: 'Retain',
    descZh: '删除 PVC 后保留底层存储卷与数据，需人工介入清理或复用',
    descEn: 'Keeps underlying volume and data after PVC deletion for manual reclamation',
    color: 'blue',
  },
  Delete: {
    zh: '自动删除',
    en: 'Delete',
    descZh: '删除 PVC 时自动同步删除底层 PV 及关联的云盘/存储资源',
    descEn: 'Automatically deletes PV and backing cloud storage when PVC is deleted',
    color: 'warning',
  },
  Recycle: {
    zh: '清空复用',
    en: 'Recycle',
    descZh: '删除 PVC 后清空卷内文件并重新变为可用状态（已废弃）',
    descEn: 'Scrubs volume data and makes it available again (deprecated)',
    color: 'default',
  },
};

export function describeReclaimPolicy(raw?: string): K8sTermInfo {
  const key = raw || '-';
  const hit = RECLAIM_POLICY_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const BINDING_MODE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Immediate: {
    zh: '立即绑定',
    en: 'Immediate',
    descZh: '创建 PVC 后立即动态创建并绑定 PV，不等待 Pod 调度',
    descEn: 'Provisions and binds the PV immediately upon PVC creation',
    color: 'blue',
  },
  WaitForFirstConsumer: {
    zh: '延迟绑定',
    en: 'WaitForFirstConsumer',
    descZh: '等到使用该 PVC 的 Pod 确定调度节点（及可用区）后再创建绑定 PV',
    descEn: 'Delays PV provisioning until a Pod using the PVC is scheduled (topology-aware)',
    color: 'cyan',
  },
};

export function describeBindingMode(raw?: string): K8sTermInfo {
  const key = raw || '-';
  const hit = BINDING_MODE_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const SECRET_TYPE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Opaque: {
    zh: '通用密钥',
    en: 'Opaque',
    descZh: '用户自定义的任意键值对密钥数据（默认 Secret 类型）',
    descEn: 'Arbitrary user-defined key-value secret data (default type)',
  },
  'kubernetes.io/tls': {
    zh: 'TLS 证书',
    en: 'TLS Certificate',
    descZh: '存储 HTTPS / TLS 公钥证书（tls.crt）与私钥（tls.key）',
    descEn: 'Stores TLS certificate (tls.crt) and private key (tls.key)',
    color: 'cyan',
  },
  'kubernetes.io/dockerconfigjson': {
    zh: '镜像仓库凭证',
    en: 'Docker Registry Auth',
    descZh: '用于拉取私有容器镜像仓库的认证配置文件（.dockerconfigjson）',
    descEn: 'Serialized Docker registry credentials for pulling private images',
    color: 'blue',
  },
  'kubernetes.io/dockercfg': {
    zh: '镜像仓库凭证 (旧)',
    en: 'Docker Auth (Legacy)',
    descZh: '旧版 Docker 镜像仓库认证配置（.dockercfg）',
    descEn: 'Legacy Docker registry credentials (.dockercfg)',
    color: 'blue',
  },
  'kubernetes.io/service-account-token': {
    zh: '服务账号令牌',
    en: 'ServiceAccount Token',
    descZh: '关联 ServiceAccount 的 API Server 认证 JWT Token',
    descEn: 'API authentication token bound to a ServiceAccount',
    color: 'purple',
  },
  'kubernetes.io/basic-auth': {
    zh: '基础认证凭证',
    en: 'Basic Auth',
    descZh: '存储用于 HTTP Basic 认证的用户名与密码',
    descEn: 'Username and password credentials for basic authentication',
  },
  'kubernetes.io/ssh-auth': {
    zh: 'SSH 密钥',
    en: 'SSH Auth',
    descZh: '存储用于 SSH 认证的私钥凭证（ssh-privatekey）',
    descEn: 'SSH private key credentials',
  },
  'bootstrap.kubernetes.io/token': {
    zh: '节点引导令牌',
    en: 'Bootstrap Token',
    descZh: '用于新节点加入集群时的临时引导认证令牌',
    descEn: 'Short-lived token used to bootstrap new nodes joining the cluster',
  },
  'helm.sh/release.v1': {
    zh: 'Helm 发布记录',
    en: 'Helm Release',
    descZh: 'Helm v3 存储发布版本清单与配置的内部元数据',
    descEn: 'Internal release metadata managed by Helm v3',
    color: 'geekblue',
  },
};

export function describeSecretType(raw?: string): K8sTermInfo {
  const key = raw || 'Opaque';
  const hit = SECRET_TYPE_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const CRD_SCOPE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Namespaced: {
    zh: '命名空间级',
    en: 'Namespaced',
    descZh: '自定义资源实例归属于特定 Namespace 命名空间内',
    descEn: 'Custom resource instances are scoped within a specific Namespace',
    color: 'blue',
  },
  Cluster: {
    zh: '集群级',
    en: 'Cluster',
    descZh: '自定义资源实例作用于整个集群，不隶属任何命名空间',
    descEn: 'Custom resource instances exist cluster-wide without a Namespace',
    color: 'purple',
  },
};

export function describeCRDScope(raw?: string): K8sTermInfo {
  const key = raw || '-';
  const hit = CRD_SCOPE_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const WORKLOAD_KIND_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Deployment: {
    zh: '无状态部署',
    en: 'Deployment',
    descZh: '最常用的无状态应用控制器，支持滚动更新、扩缩容与版本回滚',
    descEn: 'Declarative controller for stateless apps with rolling updates and rollback',
  },
  StatefulSet: {
    zh: '有状态集',
    en: 'StatefulSet',
    descZh: '适用于数据库、消息队列等有状态应用，提供稳定网络标识与独立持久存储',
    descEn: 'Manages stateful apps with stable pod identities and persistent storage',
  },
  DaemonSet: {
    zh: '守护进程集',
    en: 'DaemonSet',
    descZh: '确保集群内每个（或符合条件的）节点都运行一个副本，常用于日志采集与监控代理',
    descEn: 'Ensures one Pod copy runs on every matching cluster node (logging/monitoring agents)',
  },
  Job: {
    zh: '一次性任务',
    en: 'Job',
    descZh: '运行有限次批处理任务，直到指定数量的 Pod 成功退出',
    descEn: 'Runs batch tasks to completion until desired Pods succeed',
  },
  CronJob: {
    zh: '定时任务',
    en: 'CronJob',
    descZh: '按 Cron 计划表达式周期性自动创建并执行 Job',
    descEn: 'Creates Jobs on a repeating Cron schedule',
  },
  HPA: {
    zh: '自动扩缩容',
    en: 'HPA',
    descZh: 'HorizontalPodAutoscaler，根据 CPU/内存或自定义指标自动调整副本数量',
    descEn: 'HorizontalPodAutoscaler automatically scales replicas based on CPU/memory metrics',
  },
};

export function describeWorkloadKind(raw: string): K8sTermInfo {
  const hit = WORKLOAD_KIND_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}

const EVENT_REASON_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  Scheduled: {
    zh: '已调度',
    en: 'Scheduled',
    descZh: 'Pod 已成功分配到目标节点',
    descEn: 'Pod successfully assigned to a node',
  },
  FailedScheduling: {
    zh: '调度失败',
    en: 'FailedScheduling',
    descZh: '没有满足资源、亲和性或污点容忍条件的可用节点',
    descEn: 'No node satisfies resource, affinity, or taint requirements',
  },
  Pulling: {
    zh: '拉取镜像中',
    en: 'Pulling',
    descZh: '正在从容器镜像仓库下载镜像',
    descEn: 'Pulling container image from registry',
  },
  Pulled: {
    zh: '镜像已就绪',
    en: 'Pulled',
    descZh: '容器镜像已拉取完成或命中本地缓存',
    descEn: 'Container image pulled or already present locally',
  },
  Created: {
    zh: '已创建容器',
    en: 'Created',
    descZh: '容器实例创建成功',
    descEn: 'Container created successfully',
  },
  Started: {
    zh: '已启动容器',
    en: 'Started',
    descZh: '容器进程已启动运行',
    descEn: 'Container process started',
  },
  Killing: {
    zh: '正在终止',
    en: 'Killing',
    descZh: '正在向容器发送终止信号以停止运行',
    descEn: 'Stopping container process',
  },
  BackOff: {
    zh: '退避重试',
    en: 'BackOff',
    descZh: '容器启动或镜像拉取持续失败，正在延迟重试',
    descEn: 'Backing off restarting failed container or pulling image',
  },
  Unhealthy: {
    zh: '健康检查失败',
    en: 'Unhealthy',
    descZh: '容器存活探针（Liveness）或就绪探针（Readiness）探测未通过',
    descEn: 'Container liveness, readiness, or startup probe failed',
  },
  ProbeWarning: {
    zh: '探针告警',
    en: 'ProbeWarning',
    descZh: '容器健康检查探针返回警告',
    descEn: 'Container health probe reported a warning',
  },
  ScalingReplicaSet: {
    zh: '调整副本集',
    en: 'ScalingReplicaSet',
    descZh: 'Deployment 控制器正在扩大或缩小 ReplicaSet 副本数',
    descEn: 'Deployment controller scaled a ReplicaSet up or down',
  },
  SuccessfulCreate: {
    zh: '创建副本成功',
    en: 'SuccessfulCreate',
    descZh: '控制器已成功创建新 Pod 副本',
    descEn: 'Controller successfully created a Pod',
  },
  SuccessfulDelete: {
    zh: '删除副本成功',
    en: 'SuccessfulDelete',
    descZh: '控制器已成功移除旧 Pod 副本',
    descEn: 'Controller successfully deleted a Pod',
  },
  FailedMount: {
    zh: '挂载卷失败',
    en: 'FailedMount',
    descZh: '无法将 PVC、ConfigMap 或 Secret 卷挂载到 Pod',
    descEn: 'Unable to mount volume into Pod',
  },
  FailedAttachVolume: {
    zh: '挂载存储失败',
    en: 'FailedAttachVolume',
    descZh: '无法将底层云盘/存储卷附加到节点',
    descEn: 'Failed to attach storage volume to node',
  },
  OOMKilling: {
    zh: '内存溢出终止',
    en: 'OOMKilling',
    descZh: '内核因内存不足强制终止了容器进程',
    descEn: 'Kernel killed container process due to out-of-memory',
  },
  Evicted: {
    zh: '已驱逐',
    en: 'Evicted',
    descZh: 'Pod 已被节点驱逐',
    descEn: 'Pod evicted from node',
  },
  NodeReady: {
    zh: '节点就绪',
    en: 'NodeReady',
    descZh: '节点状态恢复为 Ready',
    descEn: 'Node status transitioned to Ready',
  },
  NodeNotReady: {
    zh: '节点未就绪',
    en: 'NodeNotReady',
    descZh: '节点状态变为 NotReady',
    descEn: 'Node status transitioned to NotReady',
  },
  SandboxChanged: {
    zh: '沙箱重建',
    en: 'SandboxChanged',
    descZh: 'Pod 容器沙箱环境发生变化，正在重新创建',
    descEn: 'Pod sandbox changed and is being recreated',
  },
  Failed: {
    zh: '执行失败',
    en: 'Failed',
    descZh: '镜像拉取或容器启动等操作失败',
    descEn: 'Operation such as image pull or container start failed',
  },
};

export function describeEventReason(raw?: string): K8sTermInfo {
  const key = raw || '-';
  const hit = EVENT_REASON_MAP[key];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const AUTH_MODE_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  kubeconfig: {
    zh: 'Kubeconfig 配置',
    en: 'Kubeconfig',
    descZh: '通过标准 kubeconfig 文件及上下文凭据连接 API Server',
    descEn: 'Authenticates via standard kubeconfig file and selected context',
  },
  token: {
    zh: 'Bearer 令牌',
    en: 'Bearer Token',
    descZh: '使用 ServiceAccount 或 OIDC Bearer Token 认证',
    descEn: 'Authenticates with a Bearer Token (ServiceAccount / OIDC)',
  },
  cert: {
    zh: '客户端证书 (mTLS)',
    en: 'Client Cert (mTLS)',
    descZh: '使用 X.509 客户端证书与私钥双向 TLS 认证',
    descEn: 'Mutual TLS authentication with X.509 client certificate and key',
  },
  mtls: {
    zh: '客户端证书 (mTLS)',
    en: 'Client Cert (mTLS)',
    descZh: '使用 X.509 客户端证书与私钥双向 TLS 认证',
    descEn: 'Mutual TLS authentication with X.509 client certificate and key',
  },
  incluster: {
    zh: '集群内凭据',
    en: 'In-Cluster',
    descZh: '使用 Pod 内自动挂载的 ServiceAccount 凭据',
    descEn: 'Uses in-cluster ServiceAccount credentials',
  },
};

export function describeAuthMode(raw?: string): K8sTermInfo {
  const key = (raw || '-').trim();
  const hit = AUTH_MODE_MAP[key.toLowerCase()];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const RBAC_VERB_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  get: { zh: '查询详情', en: 'get', descZh: '读取单个资源对象的完整信息', descEn: 'Read a single resource object' },
  list: { zh: '列举列表', en: 'list', descZh: '获取同类资源的列表集合', descEn: 'List a collection of resources' },
  watch: { zh: '监听变更', en: 'watch', descZh: '实时订阅资源的增删改事件流', descEn: 'Watch real-time changes to resources' },
  create: { zh: '创建', en: 'create', descZh: '新建资源对象', descEn: 'Create new resource objects' },
  update: { zh: '全量更新', en: 'update', descZh: '替换更新整个资源配置', descEn: 'Replace an existing resource object' },
  patch: { zh: '局部修改', en: 'patch', descZh: '对资源字段进行局部补丁更新', descEn: 'Partially update fields on a resource' },
  delete: { zh: '删除', en: 'delete', descZh: '删除指定资源对象', descEn: 'Delete a resource object' },
};

export function describeRbacVerb(raw?: string): K8sTermInfo {
  const key = (raw || '-').trim();
  const hit = RBAC_VERB_MAP[key.toLowerCase()];
  return hit ? { raw: key, ...hit } : makeFallback(key);
}

const MCP_ACCESS_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  read: {
    zh: '只读',
    en: 'read',
    descZh: '仅查询集群状态与配置，不产生任何资源变更',
    descEn: 'Read-only inspection with zero cluster mutations',
    color: 'blue',
  },
  write: {
    zh: '可写',
    en: 'write',
    descZh: '执行扩缩容、滚动重启、镜像更新等常规运维变更',
    descEn: 'Standard operational mutations such as scale, restart, or image update',
    color: 'warning',
  },
  full: {
    zh: '高危',
    en: 'full',
    descZh: '包含删除资源、驱逐节点或容器内命令执行等高权限操作',
    descEn: 'High-impact operations including deletion, node drain, or pod exec',
    color: 'error',
  },
};

export function describeMcpAccess(raw: string): K8sTermInfo {
  const hit = MCP_ACCESS_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}

const MCP_TOOLSET_MAP: Record<string, Omit<K8sTermInfo, 'raw'>> = {
  cluster: { zh: '集群', en: 'cluster', descZh: '集群概览、节点、命名空间与资源配额', descEn: 'Cluster overview, nodes, namespaces & quotas' },
  workloads: { zh: '工作负载', en: 'workloads', descZh: 'Deployment/StatefulSet/DaemonSet/Job/CronJob 与 HPA', descEn: 'Workloads and HPA management' },
  pods: { zh: '容器组', en: 'pods', descZh: 'Pod 列表、详情、日志、事件与命令执行', descEn: 'Pods, logs, events & exec' },
  network: { zh: '网络', en: 'network', descZh: 'Service、Endpoints、Ingress 与网络策略', descEn: 'Services, Endpoints, Ingress & NetworkPolicies' },
  configs: { zh: '配置与存储', en: 'configs', descZh: 'ConfigMap、Secret 元数据与 PVC/PV/StorageClass', descEn: 'ConfigMaps, Secrets metadata & Storage' },
  extensions: { zh: '扩展', en: 'extensions', descZh: 'CRD 自定义资源与 Helm v3 发布记录', descEn: 'CRDs & Helm v3 releases' },
  release: { zh: '发布协同', en: 'release', descZh: '发布前检查、镜像发布等待与清理 YAML', descEn: 'Pre-release gates, rollout wait & clean YAML' },
};

export function describeMcpToolset(raw: string): K8sTermInfo {
  const hit = MCP_TOOLSET_MAP[raw];
  return hit ? { raw, ...hit } : makeFallback(raw);
}
