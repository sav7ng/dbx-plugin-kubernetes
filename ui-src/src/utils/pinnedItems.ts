export const PINNED_STORAGE_KEY = 'pinned-items';

export type PinnedItemKind = 'namespace' | 'workload';

export interface PinnedItem {
  kind: PinnedItemKind;
  key: string;
  label: string;
  namespace?: string;
  workloadKind?: string;
}

export function normalizePinnedItems(raw: unknown): PinnedItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: PinnedItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const kind = rec.kind === 'namespace' || rec.kind === 'workload' ? rec.kind : null;
    const key = String(rec.key || '').trim();
    const label = String(rec.label || key).trim();
    if (!kind || !key) continue;
    const id = `${kind}:${key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      kind,
      key,
      label,
      namespace: rec.namespace ? String(rec.namespace) : undefined,
      workloadKind: rec.workloadKind ? String(rec.workloadKind) : undefined,
    });
  }
  return out;
}

export function isItemPinned(items: PinnedItem[], kind: PinnedItemKind, key: string): boolean {
  return items.some((i) => i.kind === kind && i.key === key);
}

export function togglePinnedItem(items: PinnedItem[], item: PinnedItem): { next: PinnedItem[]; pinned: boolean } {
  if (isItemPinned(items, item.kind, item.key)) {
    return { next: items.filter((i) => !(i.kind === item.kind && i.key === item.key)), pinned: false };
  }
  return { next: [...items, item], pinned: true };
}

export function removePinnedItem(items: PinnedItem[], kind: PinnedItemKind, key: string): PinnedItem[] {
  return items.filter((i) => !(i.kind === kind && i.key === key));
}
