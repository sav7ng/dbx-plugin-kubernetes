import { describe, expect, it } from 'vitest';
import { isItemPinned, normalizePinnedItems, removePinnedItem, togglePinnedItem } from './pinnedItems';

describe('pinnedItems', () => {
  it('toggles, deduplicates, and removes items', () => {
    const start = normalizePinnedItems([
      { kind: 'namespace', key: 'prod', label: 'prod' },
      { kind: 'namespace', key: 'prod', label: 'prod duplicate' },
      { kind: 'invalid', key: 'x', label: 'x' },
    ]);
    expect(start).toHaveLength(1);
    expect(isItemPinned(start, 'namespace', 'prod')).toBe(true);

    const added = togglePinnedItem(start, { kind: 'workload', key: 'Deployment/prod/api', label: 'api', namespace: 'prod', workloadKind: 'Deployment' });
    expect(added.pinned).toBe(true);
    expect(added.next).toHaveLength(2);

    const removed = removePinnedItem(added.next, 'namespace', 'prod');
    expect(removed).toHaveLength(1);
    expect(isItemPinned(removed, 'workload', 'Deployment/prod/api')).toBe(true);
  });
});
