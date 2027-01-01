import { describe, expect, it } from 'vitest';
import type { WorkloadSummary } from '../types/k8s';
import { parsePropertiesText } from './propertiesParser';
import { groupWorkloadsByLayer, parseServicePort } from './workloadLayers';

const WL = (name: string, layer?: string, status = 'Healthy', ts = '2026-01-01T00:00:00Z'): WorkloadSummary => ({
  kind: 'Deployment',
  name,
  namespace: 'prod',
  desired: 2,
  ready: 2,
  available: 2,
  updated: 2,
  status,
  images: ['nginx:1.27'],
  layer,
  creationTimestamp: ts,
});

describe('workloadLayers & propertiesParser', () => {
  it('groups workloads by layer with well-known ordering and hidden filter', () => {
    const items = [
      WL('misc-job'),
      WL('gw-b', 'gateway'),
      WL('gw-a', 'gateway'),
      WL('orders', 'business'),
      WL('custom-svc', 'analytics'),
    ];
    const res = groupWorkloadsByLayer(items, 'name-asc', new Set(['analytics']));
    expect(res.allLayers).toEqual(['gateway', 'business', 'analytics', 'Default']);
    expect(res.hiddenCount).toBe(1);
    expect(res.visibleGroups.map((g) => g.layer)).toEqual(['gateway', 'business', 'Default']);
    expect(res.visibleGroups[0].items.map((x) => x.name)).toEqual(['gw-a', 'gw-b']);
  });

  it('parses Service port specs into structured badges', () => {
    expect(parseServicePort('20000:30001/TCP')).toEqual({
      port: '20000',
      nodePort: '30001',
      protocol: 'TCP',
    });
    expect(parseServicePort('80/udp')).toEqual({
      port: '80',
      nodePort: undefined,
      protocol: 'UDP',
    });
  });

  it('parses .properties and .ini content cleanly', () => {
    const parsed = parsePropertiesText(`
# comment
; ini comment
[server]
APP_ENV = production
API_URL=https://api.example.com:8443
QUOTED="hello world"
PORT: 8080
    `);
    expect(parsed).toEqual({
      APP_ENV: 'production',
      API_URL: 'https://api.example.com:8443',
      QUOTED: 'hello world',
      PORT: '8080',
    });
  });
});
