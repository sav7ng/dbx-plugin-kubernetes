import { describe, expect, it } from 'vitest';
import { computeLineDiff, dumpYaml, parseYamlObject } from './yaml';

describe('yaml utils', () => {
  it('parses valid Kubernetes YAML and rejects invalid objects', () => {
    const ok = parseYamlObject('apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: demo\n');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.kind).toBe('ConfigMap');
      expect(dumpYaml(ok.value)).toContain('kind: ConfigMap');
    }

    expect(parseYamlObject('- just\n- a\n- list').ok).toBe(false);
    expect(parseYamlObject('invalid: [unclosed').ok).toBe(false);
  });

  it('computes added and removed diff lines', () => {
    const diff = computeLineDiff('replicas: 2\nimage: app:v1\n', 'replicas: 3\nimage: app:v2\n');
    expect(diff.added).toBeGreaterThanOrEqual(2);
    expect(diff.removed).toBeGreaterThanOrEqual(2);
    expect(diff.lines.some((l) => l.type === 'add' && l.text.includes('replicas: 3'))).toBe(true);
  });
});
