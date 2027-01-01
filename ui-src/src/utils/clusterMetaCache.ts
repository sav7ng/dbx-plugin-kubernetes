export const CLUSTER_META_STORAGE_KEY = 'global:cluster-meta-map';

export interface ClusterCardMeta {
  gitVersion?: string;
  serverUrl?: string;
  authMode?: string;
  contextName?: string;
  lastConnectedAt?: number;
}

export function normalizeClusterMetaMap(raw: unknown): Record<string, ClusterCardMeta> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, ClusterCardMeta> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const id = key.trim();
    if (!id || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const entry: ClusterCardMeta = {};
    if (typeof rec.gitVersion === 'string' && rec.gitVersion.trim()) {
      entry.gitVersion = rec.gitVersion.trim();
    }
    if (typeof rec.serverUrl === 'string' && rec.serverUrl.trim()) {
      entry.serverUrl = rec.serverUrl.trim();
    }
    if (typeof rec.authMode === 'string' && rec.authMode.trim()) {
      entry.authMode = rec.authMode.trim();
    }
    if (typeof rec.contextName === 'string' && rec.contextName.trim()) {
      entry.contextName = rec.contextName.trim();
    }
    if (typeof rec.lastConnectedAt === 'number' && Number.isFinite(rec.lastConnectedAt) && rec.lastConnectedAt > 0) {
      entry.lastConnectedAt = rec.lastConnectedAt;
    }
    if (Object.keys(entry).length > 0) {
      out[id] = entry;
    }
  }
  return out;
}

export function mergeClusterMeta(
  map: Record<string, ClusterCardMeta>,
  connectionId: string,
  patch: ClusterCardMeta,
): Record<string, ClusterCardMeta> {
  const id = connectionId.trim();
  if (!id) return map;
  const prev = map[id] || {};
  const nextEntry: ClusterCardMeta = {
    gitVersion: patch.gitVersion ?? prev.gitVersion,
    serverUrl: patch.serverUrl ?? prev.serverUrl,
    authMode: patch.authMode ?? prev.authMode,
    contextName: patch.contextName ?? prev.contextName,
    lastConnectedAt: patch.lastConnectedAt ?? prev.lastConnectedAt,
  };
  return {
    ...map,
    [id]: nextEntry,
  };
}

export function formatRelativeConnected(ts?: number, isEn = false): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) {
    return isEn ? 'Not connected yet' : '尚未连接';
  }
  const diffSecs = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSecs < 60) return isEn ? 'Just now' : '刚刚连接';
  const mins = Math.floor(diffSecs / 60);
  if (mins < 60) return isEn ? `${mins}m ago` : `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return isEn ? `${hours}h ago` : `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return isEn ? `${days}d ago` : `${days} 天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return isEn ? `${months}mo ago` : `${months} 个月前`;
  const years = Math.floor(days / 365);
  return isEn ? `over ${years} ${years === 1 ? 'year' : 'years'}` : `超过 ${years} 年`;
}

export function formatServerHost(serverUrl?: string): string {
  if (!serverUrl) return '';
  try {
    return new URL(serverUrl).host || serverUrl;
  } catch {
    return serverUrl.replace(/^https?:\/\//i, '');
  }
}
