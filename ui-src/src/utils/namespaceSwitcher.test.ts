import { describe, expect, it } from 'vitest';
import type { NamespaceSummary } from '../types/k8s';
import {
  formatRelativeConnected,
  formatServerHost,
  mergeClusterMeta,
  normalizeClusterMetaMap,
} from './clusterMetaCache';
import { filterAndSortNamespaces } from './namespaceSwitcher';

const NS = (name: string): NamespaceSummary => ({
  name,
  status: 'Active',
  creationTimestamp: '2026-01-01T00:00:00Z',
});

describe('namespaceSwitcher & clusterMetaCache', () => {
  const list = [NS('zeta'), NS('app-10'), NS('app-2'), NS('default'), NS('kube-system')];

  it('floats starred namespaces to the top with natural alphabetical sorting', () => {
    const starred = new Set(['zeta', 'app-10']);
    const result = filterAndSortNamespaces(list, starred, '', true).map((n) => n.name);
    expect(result).toEqual(['app-10', 'zeta', 'app-2', 'default', 'kube-system']);
  });

  it('filters by keyword case-insensitively', () => {
    const result = filterAndSortNamespaces(list, new Set(['zeta']), 'APP', true).map((n) => n.name);
    expect(result).toEqual(['app-2', 'app-10']);
  });

  it('restricts to starred when showAll is false and starred is non-empty, else shows all', () => {
    const starred = new Set(['default', 'zeta']);
    expect(filterAndSortNamespaces(list, starred, '', false).map((n) => n.name)).toEqual([
      'default',
      'zeta',
    ]);
    expect(filterAndSortNamespaces(list, new Set(), '', false).map((n) => n.name)).toEqual([
      'app-2',
      'app-10',
      'default',
      'kube-system',
      'zeta',
    ]);
  });

  it('normalizes and merges cluster metadata without leaking extra fields', () => {
    const normalized = normalizeClusterMetaMap({
      'conn-1': {
        gitVersion: ' v1.30.1 ',
        serverUrl: 'https://k8s.example.com:6443',
        lastConnectedAt: 1700000000000,
        token: 'should-be-dropped',
      },
      '': { gitVersion: 'bad' },
      'conn-2': 'invalid',
    });
    expect(normalized).toEqual({
      'conn-1': {
        gitVersion: 'v1.30.1',
        serverUrl: 'https://k8s.example.com:6443',
        lastConnectedAt: 1700000000000,
      },
    });

    const merged = mergeClusterMeta(normalized, 'conn-1', { authMode: 'kubeconfig' });
    expect(merged['conn-1']).toEqual({
      gitVersion: 'v1.30.1',
      serverUrl: 'https://k8s.example.com:6443',
      authMode: 'kubeconfig',
      lastConnectedAt: 1700000000000,
    });
    expect(formatServerHost('https://k8s.example.com:6443')).toBe('k8s.example.com:6443');
    expect(formatRelativeConnected(undefined, true)).toBe('Not connected yet');
  });
});
