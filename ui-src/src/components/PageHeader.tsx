import React from 'react';
import { Flex, Typography } from 'antd';

export const PageHeader: React.FC<{ title: string; subtitle?: string; extra?: React.ReactNode }> = ({
  title,
  subtitle,
  extra,
}) => (
  <Flex justify="space-between" align="flex-end" wrap gap={12}>
    <div>
      <h1 className="k8s-page-title">{title}</h1>
      {subtitle && <Typography.Text className="k8s-page-subtitle">{subtitle}</Typography.Text>}
    </div>
    {extra && <div>{extra}</div>}
  </Flex>
);
