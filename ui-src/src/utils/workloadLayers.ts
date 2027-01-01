import type { WorkloadSummary } from '../types/k8s';
import { compareAge, compareText } from './tableSort';

export type WorkloadSortMode = 'name-asc' | 'name-desc' | 'age-desc' | 'status';

export interface WorkloadLayerGroup {
  layer: string;
  items: WorkloadSummary[];
}

const LAYER_ORDER = ['gateway', 'web', 'application', 'app', 'business', 'svc', 'service', 'db', 'database', 'monitor'];

function layerRank(name: string): number {
  const lower = name.toLowerCase();
  if (lower === 'default') return 999;
  const idx = LAYER_ORDER.indexOf(lower);
  return idx >= 0 ? idx : 100;
}

export function groupWorkloadsByLayer(
  items: WorkloadSummary[],
  sortMode: WorkloadSortMode = 'name-asc',
  hiddenLayers: ReadonlySet<string> = new Set(),
): { visibleGroups: WorkloadLayerGroup[]; allLayers: string[]; hiddenCount: number } {
  const bucket = new Map<string, WorkloadSummary[]>();
  for (const item of items) {
    const layer = (item.layer || '').trim() || 'Default';
    const arr = bucket.get(layer);
    if (arr) arr.push(item);
    else bucket.set(layer, [item]);
  }

  const allLayers = Array.from(bucket.keys()).sort((a, b) => {
    const ra = layerRank(a);
    const rb = layerRank(b);
    if (ra !== rb) return ra - rb;
    return compareText(a, b);
  });

  const sorter = (a: WorkloadSummary, b: WorkloadSummary): number => {
    switch (sortMode) {
      case 'name-desc':
        return compareText(b.name, a.name);
      case 'age-desc':
        return compareAge(b.creationTimestamp, a.creationTimestamp) || compareText(a.name, b.name);
      case 'status':
        return compareText(a.status, b.status) || compareText(a.name, b.name);
      case 'name-asc':
      default:
        return compareText(a.name, b.name);
    }
  };

  let hiddenCount = 0;
  const visibleGroups: WorkloadLayerGroup[] = [];
  for (const layer of allLayers) {
    if (hiddenLayers.has(layer)) {
      hiddenCount += 1;
      continue;
    }
    const list = [...(bucket.get(layer) || [])].sort(sorter);
    visibleGroups.push({ layer, items: list });
  }

  return { visibleGroups, allLayers, hiddenCount };
}

export interface ParsedServicePort {
  port: string;
  nodePort?: string;
  protocol: string;
}

/** Parses Service port specs such as "20000:30001/TCP" or "80/TCP". */
export function parseServicePort(raw: string): ParsedServicePort {
  const trimmed = (raw || '').trim();
  const [portPart, protoPart] = trimmed.split('/');
  const [port, nodePort] = (portPart || '').split(':');
  return {
    port: port || trimmed,
    nodePort: nodePort || undefined,
    protocol: (protoPart || 'TCP').toUpperCase(),
  };
}
