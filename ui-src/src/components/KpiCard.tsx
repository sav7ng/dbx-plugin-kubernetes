import React from 'react';
import { Card, Flex, Skeleton, Typography } from 'antd';
import { RightOutlined } from '@ant-design/icons';
import { AnimatedNumber } from './AnimatedNumber';

interface KpiCardProps {
  label: string;
  value: number | string;
  decimals?: number;
  suffix?: string;
  hint?: string;
  icon?: React.ReactNode;
  accent?: string;
  loading?: boolean;
  onClick?: () => void;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  decimals = 0,
  suffix,
  hint,
  icon,
  accent,
  loading = false,
  onClick,
}) => {
  const classes = ['k8s-kpi-card', onClick && !loading ? 'k8s-kpi-card--interactive' : ''].filter(Boolean).join(' ');
  return (
    <Card className={classes} onClick={loading ? undefined : onClick} bordered>
      <Flex justify="space-between" align="center">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {label}
        </Typography.Text>
        <span style={{ color: accent || 'var(--k8s-text-tertiary)', fontSize: 15 }}>{icon}</span>
      </Flex>
      {loading ? (
        <Skeleton.Input active size="small" style={{ width: 96, height: 28 }} />
      ) : (
        <Flex justify="space-between" align="flex-end" gap={8}>
          <div className="tabular-nums" style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.1, color: 'var(--k8s-text-primary)' }}>
            {typeof value === 'number' ? <AnimatedNumber value={value} decimals={decimals} /> : value}
            {suffix && (
              <span style={{ fontSize: 12, fontWeight: 400, marginLeft: 4, color: 'var(--k8s-text-tertiary)' }}>
                {suffix}
              </span>
            )}
          </div>
          {onClick && <RightOutlined className="k8s-kpi-arrow" />}
        </Flex>
      )}
      {hint && (
        loading ? (
          <Skeleton.Input active size="small" style={{ width: 120, height: 14 }} />
        ) : (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {hint}
          </Typography.Text>
        )
      )}
    </Card>
  );
};
