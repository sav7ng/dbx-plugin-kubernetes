import type { ClusterOverview } from '../types/k8s';

export const DASHBOARD_CACHE_KEY = 'dashboard-overview';

export interface DashboardCacheEntry {
  overview: ClusterOverview;
  updatedAt: number;
}

const memCache = new Map<string, DashboardCacheEntry>();

export function cacheKeyFor(connectionId: string, namespace: string): string {
  return `${connectionId}::${namespace || '_all'}`;
}

export function readDashboardMemCache(connectionId: string, namespace: string): DashboardCacheEntry | null {
  return memCache.get(cacheKeyFor(connectionId, namespace)) ?? null;
}

export function writeDashboardMemCache(connectionId: string, namespace: string, entry: DashboardCacheEntry): void {
  memCache.set(cacheKeyFor(connectionId, namespace), entry);
}

export function isValidCacheEntry(raw: unknown): raw is DashboardCacheEntry {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Record<string, unknown>;
  return typeof rec.updatedAt === 'number' && Boolean(rec.overview) && typeof rec.overview === 'object';
}
