import React, { useEffect, useState } from 'react';
import { Alert, Button, Flex, Form, InputNumber, Modal, Space, Tag, Typography, message } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import { copyText, invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { PortForwardInfo } from '../types/k8s';

export const PortForwardModal: React.FC = () => {
  const { connectionId, portForwardTarget, closePortForward, locale, triggerRefresh } = useWorkbench();
  const isEn = locale === 'en';
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PortForwardInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (portForwardTarget) {
      setResult(null);
      setError('');
      form.setFieldsValue({
        remotePort: portForwardTarget.defaultPort || 8080,
        localPort: 0,
      });
    }
  }, [portForwardTarget, form]);

  const handleStart = async () => {
    if (!portForwardTarget || !connectionId) return;
    const vals = await form.validateFields();
    setSubmitting(true);
    setError('');
    try {
      const info = await invokeRPC<PortForwardInfo>('k8s/portforward/start', {
        connectionId,
        namespace: portForwardTarget.namespace,
        pod: portForwardTarget.pod || '',
        serviceName: portForwardTarget.serviceName || '',
        remotePort: Number(vals.remotePort),
        localPort: Number(vals.localPort || 0),
      });
      setResult(info);
      triggerRefresh();
      message.success(isEn ? `Forwarding ${info.localAddress}` : `已开启回环转发：${info.localAddress}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const targetLabel = portForwardTarget
    ? portForwardTarget.pod
      ? `Pod ${portForwardTarget.namespace}/${portForwardTarget.pod}`
      : `Service ${portForwardTarget.namespace}/${portForwardTarget.serviceName}`
    : '';

  const kubectlHint = error.includes('kubectl port-forward')
    ? error.slice(error.indexOf('kubectl port-forward')).replace(/\)$/, '')
    : '';

  return (
    <Modal
      open={Boolean(portForwardTarget)}
      title={isEn ? `Local Port-Forward · ${targetLabel}` : `本机端口转发 · ${targetLabel}`}
      onCancel={closePortForward}
      footer={
        result
          ? [<Button key="close" type="primary" onClick={closePortForward}>{isEn ? 'Done' : '完成'}</Button>]
          : [
              <Button key="cancel" onClick={closePortForward}>{isEn ? 'Cancel' : '取消'}</Button>,
              <Button key="start" type="primary" loading={submitting} onClick={() => void handleStart()}>
                {isEn ? 'Start Forward' : '开启转发'}
              </Button>,
            ]
      }
    >
      <Flex vertical gap={12}>
        <Alert
          type="info"
          showIcon
          message={
            <Space size={6}>
              <Tag color="cyan">127.0.0.1 only</Tag>
              <span>
                {isEn
                  ? 'Strictly bound to local loopback; auto-stopped on disconnect.'
                  : '安全约束：仅绑定本机回环 127.0.0.1，断开集群连接时自动关闭。'}
              </span>
            </Space>
          }
        />

        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            description={
              kubectlHint ? (
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  style={{ marginTop: 6 }}
                  onClick={() => void copyText(kubectlHint).then((ok) => ok && message.success(isEn ? 'Copied kubectl command' : '已复制 kubectl 命令'))}
                >
                  {isEn ? 'Copy kubectl command' : '复制 kubectl 命令'}
                </Button>
              ) : undefined
            }
          />
        )}

        {result ? (
          <Alert
            type="success"
            showIcon
            message={isEn ? 'Port-forward is active' : '端口转发已就绪'}
            description={
              <Flex align="center" justify="space-between" gap={8} style={{ marginTop: 6 }}>
                <Typography.Text className="mono-text" strong>{`http://${result.localAddress}`}</Typography.Text>
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => void copyText(`http://${result.localAddress}`).then((ok) => ok && message.success(isEn ? 'Copied' : '已复制'))}
                >
                  {isEn ? 'Copy URL' : '复制地址'}
                </Button>
              </Flex>
            }
          />
        ) : (
          <Form form={form} layout="vertical">
            <Form.Item name="remotePort" label={isEn ? 'Remote Port (1-65535)' : '远端端口（1-65535）'} rules={[{ required: true }]}>
              <InputNumber min={1} max={65535} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item
              name="localPort"
              label={isEn ? 'Local Port (0 = auto, or 1024-65535)' : '本地端口（0 为自动分配，或 1024-65535）'}
            >
              <InputNumber min={0} max={65535} style={{ width: '100%' }} />
            </Form.Item>
          </Form>
        )}
      </Flex>
    </Modal>
  );
};
