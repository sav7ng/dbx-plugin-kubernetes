import React from 'react';
import { Tag } from 'antd';

const STATUS_COLOR: Record<string, string> = {
  Ready: 'success',
  Running: 'success',
  Healthy: 'success',
  Active: 'success',
  Bound: 'success',
  Completed: 'success',
  Succeeded: 'success',
  Available: 'success',
  Progressing: 'processing',
  Pending: 'warning',
  Suspended: 'default',
  Cordoned: 'warning',
  Terminating: 'warning',
  Degraded: 'error',
  NotReady: 'error',
  Failed: 'error',
  CrashLoopBackOff: 'error',
  ImagePullBackOff: 'error',
  ErrImagePull: 'error',
  OOMKilled: 'error',
  Warning: 'warning',
  Normal: 'blue',
};

export const StatusTag: React.FC<{ status?: string }> = ({ status }) => {
  const label = status || 'Unknown';
  return <Tag color={STATUS_COLOR[label] || 'default'}>{label}</Tag>;
};
