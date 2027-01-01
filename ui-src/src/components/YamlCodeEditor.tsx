import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Spin } from 'antd';
import type { LocaleKey } from '../i18n/messages';
import {
  analyzeYamlLines,
  buildYamlTree,
  extractYamlSections,
  type YamlLineInfo,
  type YamlSection,
  type YamlTreeNode,
} from '../utils/yamlHighlight';

interface YamlCodeEditorProps {
  value: string;
  onChange?: (val: string) => void;
  readOnly?: boolean;
  height?: number | string;
  indentSize?: number;
  locale?: LocaleKey;
  loading?: boolean;
}

const ALL_SECTION_KEY = '__all__';

function renderIndentGuides(
  line: YamlLineInfo,
  showGuides: boolean,
  activeScopeDepth: number,
  indentSize: number,
): React.ReactNode {
  if (line.isBlank) {
    if (!showGuides || line.indentLevel <= 0) {
      return line.leadingIndent || null;
    }
    return (
      <>
        {line.leadingIndent || null}
        <span className="k8s-yaml-blank-guides" aria-hidden="true">
          {Array.from({ length: line.indentLevel }, (_, idx) => {
            const isActive = activeScopeDepth > 0 && idx === activeScopeDepth - 1;
            return (
              <span
                key={idx}
                className={`k8s-yaml-blank-guide k8s-yaml-indent--d${idx % 6}${isActive ? ' k8s-yaml-indent--active' : ''}`}
                style={{ width: `${indentSize}ch` }}
              />
            );
          })}
        </span>
      </>
    );
  }

  if (line.indentSegments.length === 0) {
    return null;
  }

  if (!showGuides) {
    return line.leadingIndent;
  }

  return line.indentSegments.map((seg, idx) => {
    const isActive = activeScopeDepth > 0 && idx === activeScopeDepth - 1;
    return (
      <span
        key={idx}
        className={`k8s-yaml-indent k8s-yaml-indent--d${idx % 6}${isActive ? ' k8s-yaml-indent--active' : ''}`}
      >
        {seg}
      </span>
    );
  });
}

function renderTokens(line: YamlLineInfo): React.ReactNode {
  if (line.tokens.length === 0) {
    return line.isBlank ? '\u200b' : null;
  }
  return line.tokens.map((tok, idx) =>
    tok.type === 'plain' ? (
      <React.Fragment key={idx}>{tok.text}</React.Fragment>
    ) : (
      <span key={idx} className={`k8s-yt-${tok.type}`}>
        {tok.text}
      </span>
    ),
  );
}

function lineNumberFromCaret(text: string, caret: number): number {
  let line = 1;
  const end = Math.min(caret, text.length);
  for (let i = 0; i < end; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function collectCollapsedIdsAtDepth(nodes: YamlTreeNode[], maxOpenDepth: number, out: Set<string>): void {
  for (const node of nodes) {
    if (node.children && node.children.length > 0) {
      if (node.depth >= maxOpenDepth) {
        out.add(node.id);
      } else {
        collectCollapsedIdsAtDepth(node.children, maxOpenDepth, out);
      }
    }
  }
}

function formatScalarPreview(node: YamlTreeNode): string {
  const txt = node.valueText ?? '';
  if (node.scalarType === 'str') {
    return JSON.stringify(txt);
  }
  return txt;
}

interface TreeRow {
  node: YamlTreeNode;
  isCollapsed: boolean;
}

function flattenTree(nodes: YamlTreeNode[], collapsed: Set<string>, out: TreeRow[]): void {
  for (const node of nodes) {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isCollapsed = hasChildren && collapsed.has(node.id);
    out.push({ node, isCollapsed });
    if (hasChildren && !isCollapsed && node.children) {
      flattenTree(node.children, collapsed, out);
    }
  }
}

export const YamlCodeEditor: React.FC<YamlCodeEditorProps> = ({
  value,
  onChange,
  readOnly = false,
  height = 460,
  indentSize = 2,
  locale = 'zh-CN',
  loading = false,
}) => {
  const isEn = locale === 'en';
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  const [showGuides, setShowGuides] = useState(true);
  const [viewMode, setViewMode] = useState<'code' | 'tree'>('code');
  const [activeSectionKey, setActiveSectionKey] = useState<string>(ALL_SECTION_KEY);
  const [collapsedLines, setCollapsedLines] = useState<Set<number>>(() => new Set());
  const [collapsedTreeIds, setCollapsedTreeIds] = useState<Set<string>>(() => new Set());
  const [activeLine, setActiveLine] = useState(1);
  const [activeTreePath, setActiveTreePath] = useState<string[]>([]);

  const lines = useMemo(() => analyzeYamlLines(value || '', indentSize), [value, indentSize]);
  const sections = useMemo(() => extractYamlSections(lines), [lines]);
  const hasSectionTabs = sections.length >= 2;

  const treeResult = useMemo(
    () => (readOnly && viewMode === 'tree' ? buildYamlTree(value || '') : null),
    [readOnly, viewMode, value],
  );

  // Switch back to code mode when entering edit mode and prune invalid collapsed state.
  useEffect(() => {
    if (!readOnly) {
      setViewMode('code');
      setActiveSectionKey(ALL_SECTION_KEY);
      setCollapsedLines((prev) => (prev.size === 0 ? prev : new Set()));
    } else {
      setCollapsedLines((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Set<number>();
        prev.forEach((idx) => {
          if (idx < lines.length && lines[idx].foldEndLine !== null) {
            next.add(idx);
          } else {
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [readOnly, lines]);

  // Reset active section tab if the document no longer contains that section.
  useEffect(() => {
    if (activeSectionKey !== ALL_SECTION_KEY && !sections.some((s) => s.key === activeSectionKey)) {
      setActiveSectionKey(ALL_SECTION_KEY);
    }
  }, [activeSectionKey, sections]);

  const activeSection: YamlSection | null = useMemo(() => {
    if (!hasSectionTabs || activeSectionKey === ALL_SECTION_KEY) return null;
    return sections.find((s) => s.key === activeSectionKey) || null;
  }, [hasSectionTabs, activeSectionKey, sections]);

  const safeActiveIdx = Math.min(Math.max(0, activeLine - 1), Math.max(0, lines.length - 1));
  const activeLineInfo = lines[safeActiveIdx];
  const activeScopeDepth = useMemo(() => {
    if (!activeLineInfo) return 0;
    if (activeLineInfo.foldEndLine !== null) {
      return activeLineInfo.indentLevel + 1;
    }
    return activeLineInfo.indentLevel;
  }, [activeLineInfo]);

  // Compute visible line indices for read-only section scoping & folding.
  const visibleIndices = useMemo(() => {
    const startIdx = readOnly && activeSection ? activeSection.startLine : 0;
    const endIdx = readOnly && activeSection ? Math.min(activeSection.endLine, lines.length - 1) : lines.length - 1;
    if (!readOnly || collapsedLines.size === 0) {
      const out: number[] = [];
      for (let i = startIdx; i <= endIdx; i += 1) {
        out.push(i);
      }
      return out;
    }
    const visible: number[] = [];
    let i = startIdx;
    while (i <= endIdx) {
      visible.push(i);
      const end = lines[i].foldEndLine;
      if (collapsedLines.has(i) && end !== null && end > i) {
        i = Math.min(end, endIdx) + 1;
      } else {
        i += 1;
      }
    }
    return visible;
  }, [readOnly, activeSection, lines, collapsedLines]);

  const visibleTreeRoots = useMemo(() => {
    if (!treeResult || !treeResult.ok) return [];
    if (!activeSection) return treeResult.nodes;
    if (typeof activeSection.docIndex === 'number') {
      const docNode = treeResult.nodes[activeSection.docIndex];
      return docNode ? [docNode] : treeResult.nodes;
    }
    const matched = treeResult.nodes.find((n) => n.key === activeSection.label);
    return matched ? [matched] : treeResult.nodes;
  }, [treeResult, activeSection]);

  const flatTreeRows = useMemo(() => {
    const rows: TreeRow[] = [];
    flattenTree(visibleTreeRoots, collapsedTreeIds, rows);
    return rows;
  }, [visibleTreeRoots, collapsedTreeIds]);

  const toggleFold = (lineIdx: number) => {
    setCollapsedLines((prev) => {
      const next = new Set(prev);
      if (next.has(lineIdx)) {
        next.delete(lineIdx);
      } else {
        next.add(lineIdx);
      }
      return next;
    });
  };

  const toggleTreeNode = (nodeId: string) => {
    setCollapsedTreeIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    if (viewMode === 'tree') {
      setCollapsedTreeIds(new Set());
    } else {
      setCollapsedLines(new Set());
    }
  };

  const handleFoldDepth = (level: number) => {
    if (viewMode === 'tree' && treeResult?.ok) {
      const next = new Set<string>();
      collectCollapsedIdsAtDepth(visibleTreeRoots, level, next);
      setCollapsedTreeIds(next);
      return;
    }
    const targetIndentLevel = Math.max(0, level - 1);
    const next = new Set<number>();
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].foldEndLine !== null && lines[i].indentLevel === targetIndentLevel) {
        next.add(i);
      }
    }
    setCollapsedLines(next);
  };

  const handleSelectSection = (key: string) => {
    setActiveSectionKey(key);
    if (key === ALL_SECTION_KEY) {
      if (!readOnly && taRef.current) {
        taRef.current.scrollTop = 0;
        handleScroll();
      }
      setActiveLine(1);
      return;
    }
    const sec = sections.find((s) => s.key === key);
    if (!sec) return;
    setActiveLine(sec.startLine + 1);
    setActiveTreePath([sec.label]);
    if (!readOnly && taRef.current) {
      taRef.current.scrollTop = sec.startLine * 20;
      handleScroll();
    }
  };

  const lineNumbersText = useMemo(
    () => lines.map((l) => l.lineNumber).join('\n'),
    [lines],
  );

  const handleScroll = () => {
    const ta = taRef.current;
    if (!ta) return;
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
    if (backdropRef.current) {
      backdropRef.current.scrollTop = ta.scrollTop;
      backdropRef.current.scrollLeft = ta.scrollLeft;
    }
  };

  const updateCaretLine = (el: HTMLTextAreaElement) => {
    setActiveLine(lineNumberFromCaret(el.value, el.selectionStart || 0));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || !onChange) return;
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const indentStr = ' '.repeat(indentSize);

    if (e.key === 'Tab') {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const lineEndIdx = value.indexOf('\n', end);
      const blockEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
      const isMultiLine = start !== end && value.slice(start, end).includes('\n');

      if (e.shiftKey) {
        const block = value.slice(lineStart, blockEnd);
        const blockLines = block.split('\n');
        let removedFirst = 0;
        let removedTotal = 0;
        const outdented = blockLines.map((ln, idx) => {
          let rm = 0;
          if (ln.startsWith('\t')) {
            rm = 1;
          } else {
            while (rm < indentSize && rm < ln.length && ln[rm] === ' ') {
              rm += 1;
            }
          }
          if (idx === 0) removedFirst = rm;
          removedTotal += rm;
          return ln.slice(rm);
        });
        const next = `${value.slice(0, lineStart)}${outdented.join('\n')}${value.slice(blockEnd)}`;
        onChange(next);
        window.requestAnimationFrame(() => {
          el.selectionStart = Math.max(lineStart, start - removedFirst);
          el.selectionEnd = Math.max(lineStart, end - removedTotal);
          updateCaretLine(el);
        });
        return;
      }

      if (isMultiLine) {
        const block = value.slice(lineStart, blockEnd);
        const blockLines = block.split('\n');
        const indented = blockLines.map((ln) => `${indentStr}${ln}`).join('\n');
        const next = `${value.slice(0, lineStart)}${indented}${value.slice(blockEnd)}`;
        onChange(next);
        window.requestAnimationFrame(() => {
          el.selectionStart = start + indentSize;
          el.selectionEnd = end + indentSize * blockLines.length;
          updateCaretLine(el);
        });
        return;
      }

      const next = `${value.slice(0, start)}${indentStr}${value.slice(end)}`;
      onChange(next);
      window.requestAnimationFrame(() => {
        el.selectionStart = start + indentSize;
        el.selectionEnd = start + indentSize;
        updateCaretLine(el);
      });
      return;
    }

    if (e.key === 'Enter' && start === end) {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const beforeCaret = value.slice(lineStart, start);
      const leadMatch = beforeCaret.match(/^[ \t]*/);
      const baseIndent = leadMatch ? leadMatch[0] : '';
      const trimmed = beforeCaret.trimEnd();
      const extraIndent = trimmed.endsWith(':') || trimmed.endsWith('-') ? indentStr : '';
      const insertion = `\n${baseIndent}${extraIndent}`;
      const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
      onChange(next);
      window.requestAnimationFrame(() => {
        const nextPos = start + insertion.length;
        el.selectionStart = nextPos;
        el.selectionEnd = nextPos;
        updateCaretLine(el);
      });
    }
  };

  const breadcrumb =
    viewMode === 'tree'
      ? activeTreePath.length
        ? activeTreePath.join(' › ')
        : activeSection?.label || (isEn ? 'root' : '根节点')
      : activeLineInfo?.path?.length
        ? activeLineInfo.path.join(' › ')
        : isEn
          ? 'root'
          : '根节点';

  const shellContent = (
    <div className="k8s-code-editor-shell" style={{ height }}>
      <div className="k8s-code-toolbar">
        <div className="k8s-code-breadcrumb" title={breadcrumb}>
          <span className="k8s-code-path mono-text">{breadcrumb}</span>
          {viewMode === 'code' ? (
            <span className="k8s-code-meta tabular-nums">
              {`Ln ${activeLineInfo?.lineNumber || 1} · L${activeLineInfo?.indentLevel ?? 0}`}
            </span>
          ) : (
            <span className="k8s-code-meta tabular-nums">
              {`${flatTreeRows.length} ${isEn ? 'nodes' : '节点'}`}
            </span>
          )}
        </div>
        <div className="k8s-code-tools">
          {readOnly && (
            <div className="k8s-yaml-mode-group" role="tablist" aria-label={isEn ? 'YAML view mode' : 'YAML 视图模式'}>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'code'}
                className={`k8s-code-tool-btn${viewMode === 'code' ? ' k8s-code-tool-btn--active' : ''}`}
                onClick={() => setViewMode('code')}
              >
                {isEn ? 'Code' : '源码'}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'tree'}
                className={`k8s-code-tool-btn${viewMode === 'tree' ? ' k8s-code-tool-btn--active' : ''}`}
                onClick={() => setViewMode('tree')}
              >
                {isEn ? 'Tree' : '层级树'}
              </button>
            </div>
          )}
          <span className="k8s-code-meta">{`${indentSize} spaces`}</span>
          <button
            type="button"
            className={`k8s-code-tool-btn${showGuides ? ' k8s-code-tool-btn--active' : ''}`}
            onClick={() => setShowGuides((v) => !v)}
          >
            {isEn ? 'Guides' : '层级线'}
          </button>
          {readOnly && (
            <>
              <button type="button" className="k8s-code-tool-btn" onClick={handleExpandAll}>
                {isEn ? 'Expand' : '全部展开'}
              </button>
              <button type="button" className="k8s-code-tool-btn" onClick={() => handleFoldDepth(1)}>
                L1
              </button>
              <button type="button" className="k8s-code-tool-btn" onClick={() => handleFoldDepth(2)}>
                L2
              </button>
              <button type="button" className="k8s-code-tool-btn" onClick={() => handleFoldDepth(3)}>
                L3
              </button>
            </>
          )}
        </div>
      </div>

      {hasSectionTabs && (
        <div className="k8s-yaml-section-tabs" role="tablist" aria-label={isEn ? 'YAML sections' : 'YAML 层次分区'}>
          <button
            type="button"
            role="tab"
            aria-selected={activeSectionKey === ALL_SECTION_KEY}
            className={`k8s-yaml-section-tab${activeSectionKey === ALL_SECTION_KEY ? ' k8s-yaml-section-tab--active' : ''}`}
            onClick={() => handleSelectSection(ALL_SECTION_KEY)}
          >
            <span>{isEn ? 'All' : '全部'}</span>
            <span className="k8s-yaml-section-count tabular-nums">{lines.length}</span>
          </button>
          {sections.map((sec) => {
            const isActive = activeSectionKey === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`k8s-yaml-section-tab${isActive ? ' k8s-yaml-section-tab--active' : ''}`}
                onClick={() => handleSelectSection(sec.key)}
                title={`${sec.label} (L${sec.startLine + 1}–L${sec.endLine + 1})`}
              >
                <span className="mono-text">{sec.label}</span>
                <span className="k8s-yaml-section-count tabular-nums">{sec.lineCount}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="k8s-code-body">
        {readOnly && viewMode === 'tree' ? (
          <div className="k8s-yaml-tree">
            {treeResult && !treeResult.ok ? (
              <div className="k8s-yaml-tree-error">
                {isEn
                  ? `Cannot build hierarchy tree (non-YAML or syntax issue): ${treeResult.error}. Switch back to Code view.`
                  : `当前内容无法解析为 YAML 层级树（可能是纯文本或格式异常）：${treeResult.error}。请切回「源码」视图查看。`}
              </div>
            ) : flatTreeRows.length === 0 ? (
              <div className="k8s-yaml-tree-error">
                {isEn ? 'Empty YAML document.' : '暂无 YAML 内容。'}
              </div>
            ) : (
              flatTreeRows.map(({ node, isCollapsed }) => {
                const hasChildren = Boolean(node.children && node.children.length > 0);
                const isActive =
                  activeTreePath.length > 0 && activeTreePath.join('.') === node.path.join('.');
                return (
                  <div
                    key={node.id}
                    className={`k8s-yaml-tree-row${isActive ? ' k8s-code-line--active' : ''}`}
                    onClick={() => setActiveTreePath(node.path)}
                  >
                    {showGuides && node.depth > 0 ? (
                      <span className="k8s-yaml-tree-guides" aria-hidden="true">
                        {Array.from({ length: node.depth }, (_, gIdx) => (
                          <span
                            key={gIdx}
                            className={`k8s-yaml-tree-guide k8s-yaml-indent--d${gIdx % 6}`}
                          />
                        ))}
                      </span>
                    ) : (
                      node.depth > 0 && (
                        <span style={{ width: node.depth * 18, flexShrink: 0 }} />
                      )
                    )}
                    {hasChildren ? (
                      <button
                        type="button"
                        className="k8s-fold-btn"
                        aria-label={isCollapsed ? 'Expand node' : 'Collapse node'}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggleTreeNode(node.id);
                        }}
                      >
                        {isCollapsed ? '▸' : '▾'}
                      </button>
                    ) : (
                      <span className="k8s-fold-spacer" />
                    )}
                    <span className="k8s-yt-key mono-text">{node.key}</span>
                    <span className="k8s-yt-colon">:</span>
                    {node.kind === 'scalar' ? (
                      <span className={`k8s-yaml-tree-val mono-text k8s-yt-${node.scalarType || 'plain'}`}>
                        {formatScalarPreview(node)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="k8s-yaml-tree-badge tabular-nums"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggleTreeNode(node.id);
                        }}
                      >
                        {node.kind === 'array' ? `[${node.childCount ?? 0}]` : `{${node.childCount ?? 0}}`}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : readOnly ? (
          <div className="k8s-code-readonly">
            {visibleIndices.map((idx) => {
              const line = lines[idx];
              const isCollapsed = collapsedLines.has(idx);
              const isFoldable = line.foldEndLine !== null && line.foldEndLine > idx;
              const hiddenCount = isFoldable ? line.foldEndLine! - idx : 0;
              const isActive = line.lineNumber === activeLine;

              return (
                <div
                  key={idx}
                  className={`k8s-code-row${isActive ? ' k8s-code-line--active' : ''}`}
                  onClick={() => setActiveLine(line.lineNumber)}
                >
                  <div className="k8s-code-gutter-cell" aria-hidden="true">
                    <span className="k8s-code-ln tabular-nums">{line.lineNumber}</span>
                    {isFoldable ? (
                      <button
                        type="button"
                        className="k8s-fold-btn"
                        aria-label={isCollapsed ? 'Expand block' : 'Collapse block'}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggleFold(idx);
                        }}
                      >
                        {isCollapsed ? '▸' : '▾'}
                      </button>
                    ) : (
                      <span className="k8s-fold-spacer" />
                    )}
                  </div>
                  <div className="k8s-code-line">
                    {renderIndentGuides(line, showGuides, activeScopeDepth, indentSize)}
                    {renderTokens(line)}
                    {isCollapsed && hiddenCount > 0 && (
                      <button
                        type="button"
                        className="k8s-fold-pill"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          toggleFold(idx);
                        }}
                      >
                        {`… ${hiddenCount} ${isEn ? 'lines' : '行'}`}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="k8s-code-edit-wrap">
            <div ref={gutterRef} className="k8s-code-gutter" aria-hidden="true">
              {lineNumbersText}
            </div>
            <div className="k8s-code-stage">
              <div ref={backdropRef} className="k8s-code-backdrop" aria-hidden="true">
                {lines.map((line, idx) => (
                  <div
                    key={idx}
                    className={`k8s-code-line${line.lineNumber === activeLine ? ' k8s-code-line--active' : ''}`}
                  >
                    {renderIndentGuides(line, showGuides, activeScopeDepth, indentSize)}
                    {renderTokens(line)}
                  </div>
                ))}
              </div>
              <textarea
                ref={taRef}
                className="k8s-code-textarea k8s-code-textarea--overlay"
                value={value}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                wrap="off"
                onScroll={handleScroll}
                onKeyDown={handleKeyDown}
                onClick={(e) => updateCaretLine(e.currentTarget)}
                onKeyUp={(e) => updateCaretLine(e.currentTarget)}
                onSelect={(e) => updateCaretLine(e.currentTarget)}
                onChange={(e) => {
                  onChange?.(e.target.value);
                  updateCaretLine(e.currentTarget);
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (loading) {
    return (
      <Spin spinning={loading} tip={isEn ? 'Loading YAML...' : '正在加载 YAML...'}>
        {shellContent}
      </Spin>
    );
  }

  return shellContent;
};
