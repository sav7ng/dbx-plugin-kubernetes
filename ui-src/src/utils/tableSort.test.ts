import { describe, expect, it } from 'vitest';
import type { NodeSummary } from '../types/k8s';
import {
  compareAge,
  compareBoolean,
  compareIP,
  compareK8sQuantity,
  compareNodeResource,
  compareNumber,
  compareRatio,
  compareStringList,
  compareText,
  compareTLSExpiry,
  parseK8sQuantity,
} from './tableSort';

function makeNode(overrides: Partial<NodeSummary>): NodeSummary {
  return {
    name: 'node',
    status: 'Ready',
    roles: [],
    unschedulable: false,
    kubeletVersion: 'v1.30.0',
    osImage: 'linux',
    containerRuntime: 'containerd',
    internalIp: '10.0.0.1',
    cpuCapacity: '4',
    cpuAllocatable: '4',
    cpuAllocMilli: 4000,
    memCapacity: '8Gi',
    memAllocatable: '8Gi',
    memAllocBytes: 8 * 1024 ** 3,
    podCount: 1,
    podAllocatable: 110,
    metricsAvailable: false,
    creationTimestamp: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('tableSort', () => {
  it('sorts text naturally and case-insensitively', () => {
    const sorted = ['pod-10', 'Pod-2', 'pod-1', null].sort(compareText);
    expect(sorted).toEqual([null, 'pod-1', 'Pod-2', 'pod-10']);
    expect(compareText(undefined, 'pod-1')).toBeLessThan(0);
    expect(compareText('v1.29.1', 'v1.30.0')).toBeLessThan(0);
    expect(compareText('a', 'b')).toBe(-compareText('b', 'a'));
  });

  it('sorts numbers and booleans antisymmetrically', () => {
    expect([10, null, 2, -1].sort(compareNumber)).toEqual([null, -1, 2, 10]);
    expect(compareNumber(undefined, -1)).toBeLessThan(0);
    expect(compareNumber(2, 10)).toBe(-compareNumber(10, 2));
    expect([true, false, null].sort(compareBoolean)).toEqual([false, null, true]);
    expect(compareBoolean(undefined, true)).toBeLessThan(0);
  });

  it('sorts age ascending from newest to oldest timestamp', () => {
    const oldest = '2026-01-01T00:00:00Z';
    const middle = '2026-06-01T00:00:00Z';
    const newest = '2026-12-01T00:00:00Z';
    expect([oldest, newest, null, middle].sort(compareAge)).toEqual([
      null,
      newest,
      middle,
      oldest,
    ]);
    expect(compareAge(undefined, newest)).toBeLessThan(0);
    expect(compareAge(newest, oldest)).toBe(-compareAge(oldest, newest));
  });

  it('sorts IP addresses with strict rank groups for empty, IPv4, and IPv6', () => {
    const ips = ['fd00::1', '10.0.0.10', '', '10.0.0.2', '-', '192.168.1.1'];
    expect(ips.sort(compareIP)).toEqual(['', '-', '10.0.0.2', '10.0.0.10', '192.168.1.1', 'fd00::1']);
    expect(compareIP('10.0.0.2', '10.0.0.10')).toBe(-compareIP('10.0.0.10', '10.0.0.2'));
    expect(compareIP('10.0.0.1', 'fd00::1')).toBeLessThan(0);
  });

  it('parses and compares Kubernetes quantities', () => {
    expect(parseK8sQuantity('250m')).toBeCloseTo(0.25);
    expect(parseK8sQuantity('2')).toBe(2);
    expect(parseK8sQuantity('500Mi')).toBe(500 * 1024 ** 2);
    expect(parseK8sQuantity('invalid')).toBeNull();

    expect(['10Gi', '500Mi', '2Gi', ''].sort(compareK8sQuantity)).toEqual([
      '',
      '500Mi',
      '2Gi',
      '10Gi',
    ]);
    expect(compareK8sQuantity('250m', '2')).toBeLessThan(0);
    expect(compareK8sQuantity('500Mi', '2Gi')).toBe(-compareK8sQuantity('2Gi', '500Mi'));
  });

  it('compares ratios, string lists, TLS expiry, and node resources', () => {
    expect(compareRatio(1, 2, 2, 2)).toBeLessThan(0);
    expect(compareRatio(0, 0, 1, 1)).toBeLessThan(0);
    expect(compareRatio(2, 4, 1, 2)).toBeGreaterThan(0);

    expect(compareStringList(['worker'], ['control-plane'])).toBeGreaterThan(0);

    const noTls = {};
    const okTls = { tlsCertExpiry: '2028-01-01T00:00:00Z', tlsDaysRemaining: 90, tlsExpired: false };
    const soonTls = { tlsCertExpiry: '2027-01-10T00:00:00Z', tlsDaysRemaining: 5, tlsExpired: false };
    const expTls = { tlsCertExpiry: '2026-01-01T00:00:00Z', tlsDaysRemaining: -10, tlsExpired: true };
    expect([okTls, noTls, expTls, soonTls].sort(compareTLSExpiry)).toEqual([
      expTls,
      soonTls,
      okTls,
      noTls,
    ]);

    const smallNode = makeNode({ cpuCapacity: '2', memCapacity: '4Gi' });
    const bigNode = makeNode({ cpuCapacity: '8', memCapacity: '16Gi' });
    const sameCpuMoreMem = makeNode({ cpuCapacity: '2', memCapacity: '16Gi' });
    expect(compareNodeResource(smallNode, bigNode)).toBeLessThan(0);
    expect(compareNodeResource(smallNode, sameCpuMoreMem)).toBeLessThan(0);
  });
});
