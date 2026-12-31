import React, { useState } from 'react';
import { CheckOutlined, CopyOutlined } from '@ant-design/icons';
import { message } from 'antd';
import { copyText } from '../bridge/dbx';

export const CopyableId: React.FC<{ value: string; mono?: boolean }> = ({ value, mono = true }) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    void copyText(value).then((ok) => {
      if (ok) {
        setCopied(true);
        message.success(value);
        window.setTimeout(() => setCopied(false), 1200);
      }
    });
  };
  return (
    <button type="button" className={`k8s-copy-id ${mono ? 'mono-text' : ''}`} onClick={handleCopy} title={value}>
      <span>{value}</span>
      {copied ? <CheckOutlined style={{ fontSize: 11, color: '#10b981' }} /> : <CopyOutlined style={{ fontSize: 11, opacity: 0.45 }} />}
    </button>
  );
};
