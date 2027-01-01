import yaml from 'js-yaml';

export type YamlTokenType =
  | 'key'
  | 'colon'
  | 'dash'
  | 'str'
  | 'num'
  | 'bool'
  | 'null'
  | 'comment'
  | 'redacted'
  | 'docsep'
  | 'plain';

export interface YamlToken {
  type: YamlTokenType;
  text: string;
}

export interface YamlLineInfo {
  lineNumber: number; // 1-indexed
  raw: string;
  indentSpaces: number;
  indentLevel: number;
  isBlank: boolean;
  leadingIndent: string;
  indentSegments: string[];
  foldEndLine: number | null; // 0-indexed inclusive end line, or null
  path: string[];
  tokens: YamlToken[];
}

/**
 * Splits leading whitespace into visual indent segments of `indentSize` spaces,
 * preserving every original character so concatenation equals `leadingWhitespace`.
 */
export function splitIndentSegments(leadingWhitespace: string, indentSize = 2): string[] {
  if (!leadingWhitespace) return [];
  const size = Math.max(1, indentSize);
  const segments: string[] = [];
  let i = 0;
  while (i < leadingWhitespace.length) {
    const ch = leadingWhitespace[i];
    if (ch === '\t') {
      segments.push('\t');
      i += 1;
      continue;
    }
    let j = i;
    while (j < leadingWhitespace.length && leadingWhitespace[j] === ' ' && j - i < size) {
      j += 1;
    }
    segments.push(leadingWhitespace.slice(i, j));
    i = j;
  }
  return segments;
}

function countIndentColumns(leadingWhitespace: string, indentSize: number): number {
  let cols = 0;
  for (let i = 0; i < leadingWhitespace.length; i += 1) {
    cols += leadingWhitespace[i] === '\t' ? indentSize : 1;
  }
  return cols;
}

function findInlineCommentIndex(text: string): number {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '\\' && inDouble) {
      i += 1;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(text[i - 1])) {
        return i;
      }
    }
  }
  return -1;
}

function classifyScalar(trimmed: string): YamlTokenType {
  if (trimmed === '<REDACTED>' || trimmed === '"<REDACTED>"' || trimmed === "'<REDACTED>'") {
    return 'redacted';
  }
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return 'str';
  }
  if (/^(true|false|True|False|TRUE|FALSE)$/.test(trimmed)) {
    return 'bool';
  }
  if (/^(null|Null|NULL|~)$/.test(trimmed)) {
    return 'null';
  }
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return 'num';
  }
  if (/^[|>][+-]?\d*$/.test(trimmed)) {
    return 'docsep';
  }
  return 'plain';
}

function tokenizeValue(value: string): YamlToken[] {
  if (!value) return [];
  const commentIdx = findInlineCommentIndex(value);
  const mainPart = commentIdx >= 0 ? value.slice(0, commentIdx) : value;
  const commentPart = commentIdx >= 0 ? value.slice(commentIdx) : '';

  const tokens: YamlToken[] = [];
  if (mainPart) {
    const match = mainPart.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (match) {
      const [, leadWs, core, trailWs] = match;
      if (leadWs) tokens.push({ type: 'plain', text: leadWs });
      if (core) tokens.push({ type: classifyScalar(core), text: core });
      if (trailWs) tokens.push({ type: 'plain', text: trailWs });
    } else {
      tokens.push({ type: 'plain', text: mainPart });
    }
  }
  if (commentPart) {
    tokens.push({ type: 'comment', text: commentPart });
  }
  return tokens;
}

/**
 * Matches a YAML mapping key at the start of `content`, requiring the colon
 * to be followed by whitespace or end-of-line so values like `http://...`
 * or `repo:5000/app:v1` are not misclassified.
 */
function matchMappingKey(content: string): { key: string; rest: string } | null {
  if (!content) return null;
  // Double-quoted key
  if (content[0] === '"') {
    for (let i = 1; i < content.length; i += 1) {
      if (content[i] === '\\') {
        i += 1;
        continue;
      }
      if (content[i] === '"') {
        if (content[i + 1] === ':' && (i + 2 === content.length || /\s/.test(content[i + 2]))) {
          return { key: content.slice(0, i + 1), rest: content.slice(i + 2) };
        }
        return null;
      }
    }
    return null;
  }
  // Single-quoted key
  if (content[0] === "'") {
    for (let i = 1; i < content.length; i += 1) {
      if (content[i] === "'") {
        if (content[i + 1] === "'" && i + 2 < content.length) {
          i += 1;
          continue;
        }
        if (content[i + 1] === ':' && (i + 2 === content.length || /\s/.test(content[i + 2]))) {
          return { key: content.slice(0, i + 1), rest: content.slice(i + 2) };
        }
        return null;
      }
    }
    return null;
  }
  // Unquoted key (stop before comment marker)
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (ch === '#' && (i === 0 || /\s/.test(content[i - 1]))) {
      return null;
    }
    if (ch === ':' && (i + 1 === content.length || /\s/.test(content[i + 1]))) {
      if (i === 0) return null;
      return { key: content.slice(0, i), rest: content.slice(i + 1) };
    }
  }
  return null;
}

function tokenizeContent(content: string): {
  tokens: YamlToken[];
  isDash: boolean;
  dashLen: number;
  isDocSep: boolean;
  isCommentOnly: boolean;
  keyLabel: string | null;
} {
  if (!content) {
    return { tokens: [], isDash: false, dashLen: 0, isDocSep: false, isCommentOnly: false, keyLabel: null };
  }
  if (content[0] === '#') {
    return {
      tokens: [{ type: 'comment', text: content }],
      isDash: false,
      dashLen: 0,
      isDocSep: false,
      isCommentOnly: true,
      keyLabel: null,
    };
  }
  const docMatch = content.match(/^(---|\.\.\.)(\s*#.*|\s*)$/);
  if (docMatch) {
    const tokens: YamlToken[] = [{ type: 'docsep', text: docMatch[1] }];
    if (docMatch[2]) {
      const commentIdx = docMatch[2].indexOf('#');
      if (commentIdx >= 0) {
        if (commentIdx > 0) tokens.push({ type: 'plain', text: docMatch[2].slice(0, commentIdx) });
        tokens.push({ type: 'comment', text: docMatch[2].slice(commentIdx) });
      } else {
        tokens.push({ type: 'plain', text: docMatch[2] });
      }
    }
    return { tokens, isDash: false, dashLen: 0, isDocSep: true, isCommentOnly: false, keyLabel: null };
  }

  const dashMatch = content.match(/^(-(?:\s+|$))/);
  if (dashMatch) {
    const dashText = dashMatch[1];
    const afterDash = content.slice(dashText.length);
    const kv = matchMappingKey(afterDash);
    if (kv) {
      return {
        tokens: [
          { type: 'dash', text: dashText },
          { type: 'key', text: kv.key },
          { type: 'colon', text: ':' },
          ...tokenizeValue(kv.rest),
        ],
        isDash: true,
        dashLen: dashText.length,
        isDocSep: false,
        isCommentOnly: false,
        keyLabel: stripKeyQuotes(kv.key),
      };
    }
    return {
      tokens: [{ type: 'dash', text: dashText }, ...tokenizeValue(afterDash)],
      isDash: true,
      dashLen: dashText.length,
      isDocSep: false,
      isCommentOnly: false,
      keyLabel: null,
    };
  }

  const kv = matchMappingKey(content);
  if (kv) {
    return {
      tokens: [{ type: 'key', text: kv.key }, { type: 'colon', text: ':' }, ...tokenizeValue(kv.rest)],
      isDash: false,
      dashLen: 0,
      isDocSep: false,
      isCommentOnly: false,
      keyLabel: stripKeyQuotes(kv.key),
    };
  }

  return {
    tokens: tokenizeValue(content),
    isDash: false,
    dashLen: 0,
    isDocSep: false,
    isCommentOnly: false,
    keyLabel: null,
  };
}

function stripKeyQuotes(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

interface PathFrame {
  indent: number;
  key: string;
  listIndex?: number;
}

function formatPath(stack: PathFrame[]): string[] {
  return stack
    .map((f) => (f.listIndex !== undefined ? (f.key ? `${f.key}[${f.listIndex}]` : `[${f.listIndex}]`) : f.key))
    .filter(Boolean);
}

/**
 * Analyzes YAML text into per-line metadata including lossless tokens,
 * indent segments, blank-line-continuous indent levels, fold ranges, and
 * ancestor YAML path breadcrumbs.
 */
export function analyzeYamlLines(text: string, indentSize = 2): YamlLineInfo[] {
  const size = Math.max(1, indentSize);
  const rawLines = (text ?? '').replace(/\r\n/g, '\n').split('\n');
  const lines: YamlLineInfo[] = [];

  const stack: PathFrame[] = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    const leadMatch = raw.match(/^[ \t]*/);
    const leadingIndent = leadMatch ? leadMatch[0] : '';
    const content = raw.slice(leadingIndent.length);
    const isBlank = content.trim().length === 0;
    const indentSpaces = countIndentColumns(leadingIndent, size);
    const indentLevel = isBlank ? 0 : Math.floor(indentSpaces / size);
    const indentSegments = splitIndentSegments(leadingIndent, size);

    const parsed = isBlank
      ? { tokens: content ? [{ type: 'plain' as const, text: content }] : [], isDash: false, dashLen: 0, isDocSep: false, isCommentOnly: false, keyLabel: null }
      : tokenizeContent(content);

    let path: string[] = [];
    if (isBlank) {
      path = formatPath(stack);
    } else if (parsed.isDocSep) {
      stack.length = 0;
      path = [];
    } else if (parsed.isCommentOnly) {
      path = formatPath(stack);
    } else if (parsed.isDash) {
      while (stack.length > 0 && stack[stack.length - 1].indent > indentSpaces) {
        stack.pop();
      }
      if (stack.length > 0) {
        const top = stack[stack.length - 1];
        if (top.indent <= indentSpaces) {
          top.listIndex = (top.listIndex ?? -1) + 1;
        }
      } else {
        stack.push({ indent: indentSpaces, key: '', listIndex: 0 });
      }
      if (parsed.keyLabel !== null) {
        stack.push({ indent: indentSpaces + parsed.dashLen, key: parsed.keyLabel });
      }
      path = formatPath(stack);
    } else if (parsed.keyLabel !== null) {
      while (stack.length > 0 && stack[stack.length - 1].indent >= indentSpaces) {
        stack.pop();
      }
      stack.push({ indent: indentSpaces, key: parsed.keyLabel });
      path = formatPath(stack);
    } else {
      path = formatPath(stack);
    }

    lines.push({
      lineNumber: i + 1,
      raw,
      indentSpaces,
      indentLevel,
      isBlank,
      leadingIndent,
      indentSegments,
      foldEndLine: null,
      path,
      tokens: parsed.tokens,
    });
  }

  // Smooth blank-line indent levels so vertical indent guides remain continuous.
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].isBlank) continue;
    let prevLevel = 0;
    for (let p = i - 1; p >= 0; p -= 1) {
      if (!lines[p].isBlank) {
        prevLevel = lines[p].indentLevel;
        break;
      }
    }
    let nextLevel = 0;
    for (let n = i + 1; n < lines.length; n += 1) {
      if (!lines[n].isBlank) {
        nextLevel = lines[n].indentLevel;
        break;
      }
    }
    lines[i].indentLevel = Math.min(prevLevel, nextLevel);
  }

  // Compute foldable block end line (0-indexed inclusive).
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].isBlank) continue;
    const baseIndent = lines[i].indentSpaces;
    let nextNonBlank = -1;
    for (let n = i + 1; n < lines.length; n += 1) {
      if (!lines[n].isBlank) {
        nextNonBlank = n;
        break;
      }
    }
    if (nextNonBlank === -1 || lines[nextNonBlank].indentSpaces <= baseIndent) {
      continue;
    }
    let end = nextNonBlank;
    for (let k = nextNonBlank + 1; k < lines.length; k += 1) {
      if (lines[k].isBlank) continue;
      if (lines[k].indentSpaces <= baseIndent) break;
      end = k;
    }
    if (end > i) {
      lines[i].foldEndLine = end;
    }
  }

  return lines;
}

export interface YamlSection {
  key: string;
  label: string;
  startLine: number; // 0-indexed inclusive
  endLine: number; // 0-indexed inclusive
  lineCount: number;
  docIndex?: number;
}

function extractDocLabel(lines: YamlLineInfo[], start: number, end: number, docIdx: number): string {
  let kind = '';
  let name = '';
  let inMetadata = false;
  let metadataIndent = -1;
  for (let i = start; i <= end; i += 1) {
    const ln = lines[i];
    if (ln.isBlank) continue;
    const trimmed = ln.raw.trim();
    if (trimmed.startsWith('#') || trimmed === '---' || trimmed === '...') continue;
    if (ln.indentSpaces === 0) {
      inMetadata = false;
      const kv = matchMappingKey(ln.raw);
      if (kv) {
        const k = stripKeyQuotes(kv.key);
        const v = kv.rest.trim().replace(/^["']|["']$/g, '');
        if (k === 'kind' && v) kind = v;
        if (k === 'metadata') {
          inMetadata = true;
          metadataIndent = ln.indentSpaces;
        }
      }
    } else if (inMetadata && ln.indentSpaces > metadataIndent && !name) {
      const content = ln.raw.slice(ln.leadingIndent.length);
      const kv = matchMappingKey(content);
      if (kv && stripKeyQuotes(kv.key) === 'name') {
        name = kv.rest.trim().replace(/^["']|["']$/g, '');
      }
    }
  }
  if (kind && name) return `${kind}/${name}`;
  if (kind) return kind;
  return `Doc ${docIdx + 1}`;
}

/**
 * Extracts top-level navigable YAML sections for tab-based hierarchy display.
 * - For multi-document YAML (`---`), returns one section per non-empty document.
 * - For single-document YAML, returns top-level block keys (e.g. metadata, spec, status, data).
 */
export function extractYamlSections(lines: YamlLineInfo[]): YamlSection[] {
  if (lines.length === 0) return [];

  // Detect multi-document boundaries.
  const docStarts: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].raw.trim();
    if (trimmed === '---' || trimmed.startsWith('--- ')) {
      docStarts.push(i);
    }
  }

  if (docStarts.length >= 2 || (docStarts.length === 1 && lines.slice(0, docStarts[0]).some((l) => !l.isBlank && !l.raw.trim().startsWith('#')))) {
    const boundaries: Array<{ start: number; end: number }> = [];
    if (docStarts[0] > 0) {
      const hasContent = lines.slice(0, docStarts[0]).some((l) => !l.isBlank && !l.raw.trim().startsWith('#'));
      if (hasContent) boundaries.push({ start: 0, end: docStarts[0] - 1 });
    }
    for (let d = 0; d < docStarts.length; d += 1) {
      const start = docStarts[d];
      const next = d + 1 < docStarts.length ? docStarts[d + 1] - 1 : lines.length - 1;
      const hasContent = lines.slice(start + 1, next + 1).some((l) => !l.isBlank && !l.raw.trim().startsWith('#') && l.raw.trim() !== '...');
      if (hasContent) {
        let end = next;
        while (end > start && lines[end].isBlank) end -= 1;
        boundaries.push({ start, end });
      }
    }
    if (boundaries.length >= 2) {
      return boundaries.map((b, idx) => ({
        key: `doc-${idx}`,
        label: extractDocLabel(lines, b.start, b.end, idx),
        startLine: b.start,
        endLine: b.end,
        lineCount: b.end - b.start + 1,
        docIndex: idx,
      }));
    }
  }

  // Single-document: collect top-level mapping block keys.
  const sections: YamlSection[] = [];
  const usedKeys = new Map<string, number>();
  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i];
    if (ln.isBlank || ln.indentSpaces !== 0) continue;
    const content = ln.raw.slice(ln.leadingIndent.length);
    if (content.startsWith('#') || content === '---' || content === '...' || content.startsWith('-')) continue;
    const kv = matchMappingKey(content);
    if (!kv || ln.foldEndLine === null || ln.foldEndLine <= i) continue;
    const baseLabel = stripKeyQuotes(kv.key);
    const seen = (usedKeys.get(baseLabel) || 0) + 1;
    usedKeys.set(baseLabel, seen);
    const uniqueKey = seen === 1 ? baseLabel : `${baseLabel}#${seen}`;
    sections.push({
      key: uniqueKey,
      label: baseLabel,
      startLine: i,
      endLine: ln.foldEndLine,
      lineCount: ln.foldEndLine - i + 1,
    });
  }
  return sections;
}

export interface YamlTreeNode {
  id: string;
  key: string;
  path: string[];
  depth: number;
  kind: 'object' | 'array' | 'scalar';
  scalarType?: YamlTokenType;
  valueText?: string;
  childCount?: number;
  children?: YamlTreeNode[];
}

function classifyJsScalar(val: unknown): { scalarType: YamlTokenType; valueText: string } {
  if (val === null || val === undefined) {
    return { scalarType: 'null', valueText: 'null' };
  }
  if (typeof val === 'boolean') {
    return { scalarType: 'bool', valueText: val ? 'true' : 'false' };
  }
  if (typeof val === 'number') {
    return { scalarType: 'num', valueText: String(val) };
  }
  const str = String(val);
  if (str === '<REDACTED>') {
    return { scalarType: 'redacted', valueText: '<REDACTED>' };
  }
  return { scalarType: 'str', valueText: str };
}

function buildNode(
  key: string,
  val: unknown,
  path: string[],
  depth: number,
  idPrefix: string,
  maxNodes: { remaining: number },
): YamlTreeNode {
  const id = idPrefix;
  if (maxNodes.remaining <= 0) {
    return { id, key, path, depth, kind: 'scalar', scalarType: 'comment', valueText: '… (truncated)' };
  }
  maxNodes.remaining -= 1;

  if (Array.isArray(val)) {
    const children = val.map((item, idx) =>
      buildNode(`[${idx}]`, item, [...path, `[${idx}]`], depth + 1, `${id}.${idx}`, maxNodes),
    );
    return { id, key, path, depth, kind: 'array', childCount: val.length, children };
  }

  if (val && typeof val === 'object' && !(val instanceof Date)) {
    const entries = Object.entries(val as Record<string, unknown>);
    const children = entries.map(([k, v], idx) =>
      buildNode(k, v, [...path, k], depth + 1, `${id}.${idx}`, maxNodes),
    );
    return { id, key, path, depth, kind: 'object', childCount: entries.length, children };
  }

  const formattedVal = val instanceof Date ? val.toISOString() : val;
  const { scalarType, valueText } = classifyJsScalar(formattedVal);
  return { id, key, path, depth, kind: 'scalar', scalarType, valueText };
}

/**
 * Parses YAML text into a collapsible hierarchy tree suitable for interactive inspection.
 */
export function buildYamlTree(text: string): { ok: true; nodes: YamlTreeNode[] } | { ok: false; error: string } {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    return { ok: true, nodes: [] };
  }
  try {
    const docs = yaml.loadAll(trimmed).filter((d) => d !== undefined && d !== null);
    if (docs.length === 0) {
      return { ok: true, nodes: [] };
    }
    const maxNodes = { remaining: 5000 };
    if (docs.length === 1) {
      const root = docs[0];
      if (Array.isArray(root)) {
        return {
          ok: true,
          nodes: root.map((item, idx) =>
            buildNode(`[${idx}]`, item, [`[${idx}]`], 0, `root.${idx}`, maxNodes),
          ),
        };
      }
      if (root && typeof root === 'object') {
        return {
          ok: true,
          nodes: Object.entries(root as Record<string, unknown>).map(([k, v], idx) =>
            buildNode(k, v, [k], 0, `root.${idx}`, maxNodes),
          ),
        };
      }
      return { ok: false, error: 'Scalar content is not a structured YAML hierarchy' };
    }

    const nodes = docs.map((doc, idx) => {
      let label = `Doc ${idx + 1}`;
      if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
        const obj = doc as Record<string, unknown>;
        const kind = typeof obj.kind === 'string' ? obj.kind : '';
        const meta = obj.metadata && typeof obj.metadata === 'object' ? (obj.metadata as Record<string, unknown>) : null;
        const name = meta && typeof meta.name === 'string' ? meta.name : '';
        if (kind && name) label = `${kind}/${name}`;
        else if (kind) label = kind;
      }
      return buildNode(label, doc, [label], 0, `doc-${idx}`, maxNodes);
    });
    return { ok: true, nodes };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
