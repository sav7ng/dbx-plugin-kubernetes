import yaml from 'js-yaml';

export function parseYamlObject(text: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  try {
    const parsed = yaml.load(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'YAML must represent a Kubernetes resource object' };
    }
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function dumpYaml(value: unknown): string {
  return yaml.dump(value, { indent: 2, lineWidth: 120, noRefs: true });
}

export interface DiffLine {
  type: 'same' | 'add' | 'del';
  text: string;
}

export function computeLineDiff(before: string, after: string): { added: number; removed: number; lines: DiffLine[] } {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  const max = Math.max(a.length, b.length);
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;

  // Compact LCS-free line diff suitable for Kubernetes YAML review dialogs.
  const bCount = new Map<string, number>();
  for (const line of b) bCount.set(line, (bCount.get(line) || 0) + 1);
  const aSet = new Set(a);

  let i = 0;
  let j = 0;
  while (i < max || j < max) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ type: 'same', text: a[i] });
      i++;
      j++;
      continue;
    }
    if (i < a.length && (j >= b.length || (bCount.get(a[i]) || 0) === 0)) {
      lines.push({ type: 'del', text: a[i] });
      removed++;
      i++;
      continue;
    }
    if (j < b.length && (i >= a.length || !aSet.has(b[j]))) {
      lines.push({ type: 'add', text: b[j] });
      added++;
      j++;
      continue;
    }
    if (i < a.length) {
      lines.push({ type: 'del', text: a[i] });
      removed++;
      i++;
    }
    if (j < b.length) {
      lines.push({ type: 'add', text: b[j] });
      added++;
      j++;
    }
  }
  return { added, removed, lines };
}
