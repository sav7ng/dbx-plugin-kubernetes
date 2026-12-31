import React, { useMemo, useRef } from 'react';

interface YamlCodeEditorProps {
  value: string;
  onChange?: (val: string) => void;
  readOnly?: boolean;
  height?: number | string;
}

export const YamlCodeEditor: React.FC<YamlCodeEditorProps> = ({
  value,
  onChange,
  readOnly = false,
  height = 460,
}) => {
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  const lineCount = useMemo(() => Math.max(1, (value || '').split('\n').length), [value]);
  const lineNumbers = useMemo(
    () => Array.from({ length: lineCount }, (_, i) => i + 1).join('\n'),
    [lineCount],
  );

  const handleScroll = () => {
    if (gutterRef.current && taRef.current) {
      gutterRef.current.scrollTop = taRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (readOnly || !onChange) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      onChange(next);
      window.requestAnimationFrame(() => {
        el.selectionStart = start + 2;
        el.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="k8s-code-editor" style={{ height }}>
      <div ref={gutterRef} className="k8s-code-gutter" aria-hidden="true">
        {lineNumbers}
      </div>
      <textarea
        ref={taRef}
        className="k8s-code-textarea"
        value={value}
        readOnly={readOnly}
        spellCheck={false}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        onChange={(e) => onChange?.(e.target.value)}
      />
    </div>
  );
};
