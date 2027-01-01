import type { NodeSummary } from '../types/k8s';

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareText(a?: string | null, b?: string | null): number {
  return naturalCollator.compare(a ?? '', b ?? '');
}

export function compareNumber(a?: number | null, b?: number | null): number {
  const numA = typeof a === 'number' && Number.isFinite(a) ? a : -Number.MAX_SAFE_INTEGER;
  const numB = typeof b === 'number' && Number.isFinite(b) ? b : -Number.MAX_SAFE_INTEGER;
  if (numA < numB) return -1;
  if (numA > numB) return 1;
  return 0;
}

export function compareBoolean(a?: boolean | null, b?: boolean | null): number {
  return (a ? 1 : 0) - (b ? 1 : 0);
}

/**
 * Compares displayed Age derived from ISO timestamps.
 * Ascending = smallest age (newest timestamp) first; descending = largest age (oldest timestamp) first.
 * Missing/invalid timestamps sort consistently before valid ones on ascend.
 */
export function compareAge(a?: string | null, b?: string | null): number {
  const tsA = a ? Date.parse(a) : Number.NaN;
  const tsB = b ? Date.parse(b) : Number.NaN;
  const validA = Number.isFinite(tsA);
  const validB = Number.isFinite(tsB);
  if (!validA && !validB) return 0;
  if (!validA) return -1;
  if (!validB) return 1;
  if (tsA > tsB) return -1;
  if (tsA < tsB) return 1;
  return 0;
}

function parseIPv4(raw: string): number | null {
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = (value * 256) + n;
  }
  return value;
}

export function compareIP(a?: string | null, b?: string | null): number {
  const norm = (v?: string | null) => {
    const trimmed = (v ?? '').trim();
    if (!trimmed || trimmed === '-') return { rank: 0, v4: 0, text: '' };
    const v4 = parseIPv4(trimmed);
    if (v4 !== null) return { rank: 1, v4, text: trimmed };
    return { rank: 2, v4: 0, text: trimmed };
  };
  const ia = norm(a);
  const ib = norm(b);
  if (ia.rank !== ib.rank) return ia.rank - ib.rank;
  if (ia.rank === 1) return compareNumber(ia.v4, ib.v4);
  return compareText(ia.text, ib.text);
}

const QUANTITY_MULTIPLIERS: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 1024,
  Mi: 1024 ** 2,
  Gi: 1024 ** 3,
  Ti: 1024 ** 4,
  Pi: 1024 ** 5,
  Ei: 1024 ** 6,
};

export function parseK8sQuantity(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z]{0,2})$/);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const suffix = match[2];
  if (!suffix) return num;
  const mult = QUANTITY_MULTIPLIERS[suffix];
  if (mult === undefined) return null;
  return num * mult;
}

export function compareK8sQuantity(a?: string | null, b?: string | null): number {
  const qa = parseK8sQuantity(a);
  const qb = parseK8sQuantity(b);
  if (qa === null && qb === null) return compareText(a, b);
  if (qa === null) return -1;
  if (qb === null) return 1;
  return compareNumber(qa, qb);
}

export function compareRatio(readyA: number, totalA: number, readyB: number, totalB: number): number {
  const ratioA = totalA > 0 ? readyA / totalA : readyA > 0 ? 1 : -1;
  const ratioB = totalB > 0 ? readyB / totalB : readyB > 0 ? 1 : -1;
  if (ratioA < ratioB) return -1;
  if (ratioA > ratioB) return 1;
  const byReady = compareNumber(readyA, readyB);
  if (byReady !== 0) return byReady;
  return compareNumber(totalA, totalB);
}

export function compareStringList(a?: string[] | null, b?: string[] | null): number {
  return compareText((a ?? []).join(', '), (b ?? []).join(', '));
}

export function compareTLSExpiry(
  a: { tlsCertExpiry?: string; tlsDaysRemaining?: number; tlsExpired?: boolean },
  b: { tlsCertExpiry?: string; tlsDaysRemaining?: number; tlsExpired?: boolean },
): number {
  const score = (item: { tlsCertExpiry?: string; tlsDaysRemaining?: number; tlsExpired?: boolean }) => {
    if (!item.tlsCertExpiry) return Number.MAX_SAFE_INTEGER;
    if (typeof item.tlsDaysRemaining === 'number' && Number.isFinite(item.tlsDaysRemaining)) {
      return item.tlsDaysRemaining;
    }
    return item.tlsExpired ? -Number.MAX_SAFE_INTEGER : 0;
  };
  return compareNumber(score(a), score(b));
}

export function compareNodeResource(a: NodeSummary, b: NodeSummary): number {
  const cpuMilli = (n: NodeSummary): number => {
    if (n.metricsAvailable && typeof n.cpuUsageMilli === 'number' && Number.isFinite(n.cpuUsageMilli)) {
      return n.cpuUsageMilli;
    }
    const parsed = parseK8sQuantity(n.cpuCapacity);
    return parsed !== null ? parsed * 1000 : -1;
  };
  const memBytes = (n: NodeSummary): number => {
    if (n.metricsAvailable && typeof n.memUsageBytes === 'number' && Number.isFinite(n.memUsageBytes)) {
      return n.memUsageBytes;
    }
    const parsed = parseK8sQuantity(n.memCapacity);
    return parsed !== null ? parsed : -1;
  };
  const byCPU = compareNumber(cpuMilli(a), cpuMilli(b));
  if (byCPU !== 0) return byCPU;
  return compareNumber(memBytes(a), memBytes(b));
}
