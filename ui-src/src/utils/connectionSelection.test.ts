import { describe, expect, it } from 'vitest';
import { resolveInitialConnection } from './connectionSelection';

describe('resolveInitialConnection', () => {
  const list = [
    { id: 'c1', name: 'Dev', connected: false },
    { id: 'c2', name: 'Prod', connected: true },
  ];

  it('prefers explicit context connectionId', () => {
    expect(resolveInitialConnection('c1', list, 'c2')).toBe('c1');
  });

  it('uses last connectionId when available', () => {
    expect(resolveInitialConnection('', list, 'c1')).toBe('c1');
  });

  it('falls back to connected entry or first entry', () => {
    expect(resolveInitialConnection('', list, 'missing')).toBe('c2');
    expect(resolveInitialConnection('', [{ id: 'c1', name: 'Dev', connected: false }], null)).toBe('c1');
    expect(resolveInitialConnection('', [], null)).toBeNull();
  });
});
