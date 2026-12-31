import React from 'react';
import { AppstoreOutlined, CloseOutlined, FolderOutlined, PushpinFilled } from '@ant-design/icons';
import { Flex, Tooltip, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { useWorkbench } from '../context/WorkbenchContext';
import type { WorkloadTarget } from '../context/WorkbenchContext';

export const PinnedSidebarSection: React.FC<{ collapsed: boolean; onExpandSidebar: () => void }> = ({
  collapsed,
  onExpandSidebar,
}) => {
  const { t, pinnedItems, setNamespace, openWorkloadDetail, unpinItem } = useWorkbench();
  const navigate = useNavigate();

  if (collapsed) {
    return (
      <Flex justify="center" style={{ padding: '8px 0' }}>
        <Tooltip placement="right" title={`${t.pinned} (${pinnedItems.length})`}>
          <button
            type="button"
            onClick={onExpandSidebar}
            aria-label={t.pinned}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#0891b2' }}
          >
            <PushpinFilled />
          </button>
        </Tooltip>
      </Flex>
    );
  }

  return (
    <div className="k8s-pin-section">
      <Flex align="center" justify="space-between" style={{ padding: '8px 16px 4px' }}>
        <Typography.Text type="secondary" style={{ fontSize: 11, fontWeight: 500, letterSpacing: '0.03em' }}>
          {t.pinned}
        </Typography.Text>
        <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 10.5 }}>
          {pinnedItems.length}
        </Typography.Text>
      </Flex>
      <div className="k8s-pin-body">
        {pinnedItems.map((item) => (
          <div key={`${item.kind}:${item.key}`} className="k8s-pin-row">
            <button
              type="button"
              className="k8s-pin-link"
              onClick={() => {
                if (item.kind === 'namespace') {
                  setNamespace(item.key);
                  navigate('/workloads');
                } else if (item.namespace && item.workloadKind) {
                  openWorkloadDetail({
                    kind: item.workloadKind as WorkloadTarget['kind'],
                    namespace: item.namespace,
                    name: item.label,
                  });
                }
              }}
            >
              {item.kind === 'namespace' ? (
                <FolderOutlined style={{ fontSize: 12, color: '#0891b2', flexShrink: 0 }} />
              ) : (
                <AppstoreOutlined style={{ fontSize: 12, color: '#0e7490', flexShrink: 0 }} />
              )}
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
            </button>
            <button
              type="button"
              className="k8s-pin-micro-btn"
              aria-label={t.unpin}
              onClick={() => unpinItem(item.kind, item.key)}
            >
              <CloseOutlined />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
