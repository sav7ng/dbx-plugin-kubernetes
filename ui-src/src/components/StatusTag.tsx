import React from 'react';
import { Tag, Tooltip } from 'antd';
import { useWorkbench } from '../context/WorkbenchContext';
import { describeStatus, formatTermLabel, formatTermTooltip } from '../utils/k8sTerms';

export const StatusTag: React.FC<{ status?: string; style?: React.CSSProperties }> = ({ status, style }) => {
  const { locale } = useWorkbench();
  const isEn = locale === 'en';
  const info = describeStatus(status);
  const label = formatTermLabel(info, isEn);
  const tip = formatTermTooltip(info, isEn);
  const tag = (
    <Tag color={info.color || 'default'} style={style}>
      {label}
    </Tag>
  );
  return tip ? <Tooltip title={tip}>{tag}</Tooltip> : tag;
};
