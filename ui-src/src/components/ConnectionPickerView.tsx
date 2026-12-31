import React from 'react';
import { Alert, Badge, Button, Card, Empty, Flex, List, Typography } from 'antd';
import { CloudServerOutlined, ReloadOutlined } from '@ant-design/icons';
import { useWorkbench } from '../context/WorkbenchContext';

export const ConnectionPickerView: React.FC = () => {
  const {
    locale,
    availableConnections,
    connectionsLoading,
    connectingConnectionId,
    connectError,
    refreshConnections,
    selectConnection,
  } = useWorkbench();
  const isEn = locale === 'en';

  return (
    <Card style={{ maxWidth: 680, margin: '48px auto' }}>
      <Flex vertical gap={16}>
        <Flex align="center" justify="space-between" wrap gap={12}>
          <Flex align="center" gap={12}>
            <CloudServerOutlined style={{ fontSize: 24, color: '#0891b2' }} />
            <div>
              <Typography.Title level={4} style={{ margin: 0 }}>
                {isEn ? 'Select a Kubernetes cluster' : '选择一个 Kubernetes 集群连接'}
              </Typography.Title>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {isEn
                  ? 'Add a Kubernetes connection in DBX sidebar using Kubeconfig, Bearer Token, or mTLS.'
                  : '在 DBX 侧边栏新建 Kubernetes 连接，支持 Kubeconfig、Bearer Token 与 mTLS 客户端证书。'}
              </Typography.Text>
            </div>
          </Flex>
          <Button icon={<ReloadOutlined spin={connectionsLoading} />} onClick={() => void refreshConnections()}>
            {isEn ? 'Refresh' : '刷新'}
          </Button>
        </Flex>

        {connectError && <Alert type="error" showIcon message={connectError} />}

        {availableConnections.length === 0 ? (
          <Empty
            description={
              isEn
                ? 'No Kubernetes connections configured yet.'
                : '暂未配置任何 Kubernetes 连接，请先在 DBX 左侧新建连接。'
            }
          />
        ) : (
          <List
            bordered
            dataSource={availableConnections}
            renderItem={(conn) => (
              <List.Item
                actions={[
                  <Button
                    key="open"
                    type="primary"
                    loading={connectingConnectionId === conn.id}
                    disabled={Boolean(connectingConnectionId && connectingConnectionId !== conn.id)}
                    onClick={() => void selectConnection(conn.id)}
                  >
                    {isEn ? 'Connect' : '连接'}
                  </Button>,
                ]}
              >
                <List.Item.Meta
                  avatar={<Badge status={conn.connected ? 'success' : 'default'} />}
                  title={conn.name}
                  description={conn.connected ? (isEn ? 'Connected' : '已连接') : (isEn ? 'Idle' : '未连接')}
                />
              </List.Item>
            )}
          />
        )}
      </Flex>
    </Card>
  );
};
