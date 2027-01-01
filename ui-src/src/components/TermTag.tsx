import React from 'react';
import { Tag, Tooltip } from 'antd';
import { useWorkbench } from '../context/WorkbenchContext';
import { formatTermLabel, formatTermTooltip, type K8sTermInfo } from '../utils/k8sTerms';

export const TermTag: React.FC<{
  term: K8sTermInfo;
  color?: string;
  style?: React.CSSProperties;
  isEn?: boolean;
}> = ({ term, color, style, isEn: isEnProp }) => {
  const { locale } = useWorkbench();
  const isEn = isEnProp ?? locale === 'en';
  const label = formatTermLabel(term, isEn);
  const tip = formatTermTooltip(term, isEn);
  const tag = (
    <Tag color={color ?? term.color} style={style}>
      {label}
    </Tag>
  );
  return tip ? <Tooltip title={tip}>{tag}</Tooltip> : tag;
};

export const TermText: React.FC<{
  term: K8sTermInfo;
  isEn?: boolean;
  showRawInZh?: boolean;
  className?: string;
  style?: React.CSSProperties;
}> = ({ term, isEn: isEnProp, showRawInZh = false, className, style }) => {
  const { locale } = useWorkbench();
  const isEn = isEnProp ?? locale === 'en';
  const label = formatTermLabel(term, isEn);
  const tip = formatTermTooltip(term, isEn);
  const content =
    !isEn && showRawInZh && term.zh !== term.raw ? `${label} (${term.raw})` : label;

  const span = (
    <span className={`${tip ? 'k8s-term-hint' : ''}${className ? ` ${className}` : ''}`} style={style}>
      {content}
    </span>
  );
  return tip ? <Tooltip title={tip}>{span}</Tooltip> : span;
};
