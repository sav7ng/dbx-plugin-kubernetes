import { describe, expect, it } from 'vitest';
import {
  analyzeYamlLines,
  buildYamlTree,
  extractYamlSections,
  splitIndentSegments,
} from './yamlHighlight';

const SAMPLE_DEPLOYMENT = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: demo-web
  labels:
    app.kubernetes.io/name: demo-web

spec:
  replicas: 2
  paused: false
  strategy: null
  template:
    spec:
      containers:
        - name: web
          image: harbor.local:5000/team/web:v1.2.3
          env:
            - name: TOKEN
              value: "<REDACTED>"
        - name: sidecar
          image: "envoyproxy/envoy:v1.30"
          # inline comment check
`;

describe('yamlHighlight utils', () => {
  it('splits indent whitespace losslessly', () => {
    expect(splitIndentSegments('      ', 2)).toEqual(['  ', '  ', '  ']);
    expect(splitIndentSegments('     ', 2)).toEqual(['  ', '  ', ' ']);
    expect(splitIndentSegments('\t  ', 2)).toEqual(['\t', '  ']);
    expect(splitIndentSegments('', 2)).toEqual([]);
  });

  it('preserves lossless round-trip invariant across every line', () => {
    const lines = analyzeYamlLines(SAMPLE_DEPLOYMENT, 2);
    const originalLines = SAMPLE_DEPLOYMENT.split('\n');
    expect(lines.length).toBe(originalLines.length);
    for (let i = 0; i < lines.length; i += 1) {
      const rebuilt = lines[i].leadingIndent + lines[i].tokens.map((t) => t.text).join('');
      expect(rebuilt).toBe(originalLines[i]);
      expect(lines[i].indentSegments.join('')).toBe(lines[i].leadingIndent);
    }
  });

  it('computes continuous indent levels across blank lines', () => {
    const yamlText = `spec:\n  template:\n\n    spec:\n      containers:\n`;
    const lines = analyzeYamlLines(yamlText, 2);
    expect(lines[2].isBlank).toBe(true);
    expect(lines[2].indentLevel).toBe(1); // min(prev=1, next=2)
  });

  it('computes fold ranges for parent YAML blocks', () => {
    const lines = analyzeYamlLines(SAMPLE_DEPLOYMENT, 2);
    const metadataLine = lines.find((l) => l.raw.startsWith('metadata:'))!;
    expect(metadataLine.foldEndLine).toBe(5);
    const specLine = lines.find((l) => l.raw.startsWith('spec:'))!;
    expect(specLine.foldEndLine).toBeGreaterThan(metadataLine.foldEndLine!);
    const replicasLine = lines.find((l) => l.raw.trim().startsWith('replicas:'))!;
    expect(replicasLine.foldEndLine).toBeNull();
  });

  it('computes nested ancestor YAML path breadcrumbs for indented and flush lists', () => {
    const lines = analyzeYamlLines(SAMPLE_DEPLOYMENT, 2);
    const sidecarImage = lines.find((l) => l.raw.includes('envoyproxy/envoy:v1.30'))!;
    expect(sidecarImage.path).toEqual(['spec', 'template', 'spec', 'containers[1]', 'image']);

    const flushYaml = `spec:\n  containers:\n  - name: api\n    image: nginx:1.27\n  - name: worker\n    image: busybox\n`;
    const flushLines = analyzeYamlLines(flushYaml, 2);
    expect(flushLines[5].path).toEqual(['spec', 'containers[1]', 'image']);
  });

  it('highlights <REDACTED>, booleans, nulls, numbers, keys, and comments', () => {
    const lines = analyzeYamlLines(SAMPLE_DEPLOYMENT, 2);
    const redactedLine = lines.find((l) => l.raw.includes('<REDACTED>'))!;
    expect(redactedLine.tokens.some((t) => t.type === 'redacted')).toBe(true);

    const replicasLine = lines.find((l) => l.raw.includes('replicas: 2'))!;
    expect(replicasLine.tokens.some((t) => t.type === 'num' && t.text === '2')).toBe(true);

    const pausedLine = lines.find((l) => l.raw.includes('paused: false'))!;
    expect(pausedLine.tokens.some((t) => t.type === 'bool' && t.text === 'false')).toBe(true);

    const strategyLine = lines.find((l) => l.raw.includes('strategy: null'))!;
    expect(strategyLine.tokens.some((t) => t.type === 'null' && t.text === 'null')).toBe(true);

    const imageLine = lines.find((l) => l.raw.includes('harbor.local:5000/team/web:v1.2.3'))!;
    expect(imageLine.tokens.find((t) => t.type === 'key')?.text).toBe('image');

    const commentLine = lines.find((l) => l.raw.includes('# inline comment check'))!;
    expect(commentLine.tokens.some((t) => t.type === 'comment')).toBe(true);
  });

  it('extracts top-level block sections for single-document YAML', () => {
    const lines = analyzeYamlLines(SAMPLE_DEPLOYMENT, 2);
    const sections = extractYamlSections(lines);
    expect(sections.map((s) => s.label)).toEqual(['metadata', 'spec']);
    expect(sections[0].startLine).toBe(2);
    expect(sections[0].endLine).toBe(5);
    expect(sections[0].lineCount).toBe(4);
    expect(sections[1].startLine).toBe(7);
    expect(sections[1].lineCount).toBe(sections[1].endLine - sections[1].startLine + 1);
  });

  it('extracts per-document sections for multi-document YAML', () => {
    const multiDoc = `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: app-cm\ndata:\n  a: "1"\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: app-svc\nspec:\n  type: ClusterIP\n`;
    const lines = analyzeYamlLines(multiDoc, 2);
    const sections = extractYamlSections(lines);
    expect(sections.map((s) => s.label)).toEqual(['ConfigMap/app-cm', 'Service/app-svc']);
    expect(sections[0].docIndex).toBe(0);
    expect(sections[1].docIndex).toBe(1);
  });

  it('returns fewer than 2 sections for flat scalar-only YAML', () => {
    const flat = `apiVersion: v1\nkind: Namespace\n`;
    const lines = analyzeYamlLines(flat, 2);
    expect(extractYamlSections(lines).length).toBeLessThan(2);
  });

  it('builds interactive YAML hierarchy tree and handles invalid YAML', () => {
    const treeRes = buildYamlTree(SAMPLE_DEPLOYMENT);
    expect(treeRes.ok).toBe(true);
    if (treeRes.ok) {
      const spec = treeRes.nodes.find((n) => n.key === 'spec');
      expect(spec?.kind).toBe('object');
      const replicas = spec?.children?.find((n) => n.key === 'replicas');
      expect(replicas?.scalarType).toBe('num');
      expect(replicas?.valueText).toBe('2');
      const paused = spec?.children?.find((n) => n.key === 'paused');
      expect(paused?.scalarType).toBe('bool');
      const strategy = spec?.children?.find((n) => n.key === 'strategy');
      expect(strategy?.scalarType).toBe('null');
      const tokenVal = spec?.children
        ?.find((n) => n.key === 'template')
        ?.children?.find((n) => n.key === 'spec')
        ?.children?.find((n) => n.key === 'containers')
        ?.children?.[0]?.children?.find((n) => n.key === 'env')
        ?.children?.[0]?.children?.find((n) => n.key === 'value');
      expect(tokenVal?.scalarType).toBe('redacted');
    }

    const bad = buildYamlTree('invalid: [unclosed');
    expect(bad.ok).toBe(false);
  });
});
