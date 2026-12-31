import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Drawer,
  Flex,
  Form,
  Input,
  Modal,
  Space,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { DeleteOutlined, EyeInvisibleOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { PageHeader } from '../components/PageHeader';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { ConfigMapDetail, ConfigMapSummary, SecretDetail, SecretSummary } from '../types/k8s';
import { decodeBase64Safe, formatAge } from '../utils/format';

export const ConfigsPage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml } = useWorkbench();
  const isEn = locale === 'en';
  const [tab, setTab] = useState<'configmaps' | 'secrets'>('configmaps');
  const [keyword, setKeyword] = useState('');
  const [configMaps, setConfigMaps] = useState<ConfigMapSummary[]>([]);
  const [secrets, setSecrets] = useState<SecretSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // ConfigMap drawer
  const [cmDetail, setCmDetail] = useState<ConfigMapDetail | null>(null);
  const [cmDraft, setCmDraft] = useState<Record<string, string>>({});
  const [savingCm, setSavingCm] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [createCmOpen, setCreateCmOpen] = useState(false);
  const [cmForm] = Form.useForm();

  const handleCreateCm = async () => {
    const vals = await cmForm.validateFields();
    try {
      await invokeRPC('k8s/configmaps/create', {
        connectionId,
        namespace: vals.namespace || namespace || 'default',
        name: vals.name,
        data: {},
      });
      message.success(isEn ? `Created ConfigMap ${vals.name}` : `已创建 ConfigMap：${vals.name}`);
      setCreateCmOpen(false);
      cmForm.resetFields();
      void load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  // Secret drawer (values masked by default, memory-only reveal!)
  const [secretDetail, setSecretDetail] = useState<SecretDetail | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [decodeB64, setDecodeB64] = useState(true);

  const load = useCallback(async () => {
    if (!connectionId) return;
    setLoading(true);
    setError('');
    try {
      if (tab === 'configmaps') {
        const res = await invokeRPC<{ items: ConfigMapSummary[] }>('k8s/configmaps/list', { connectionId, namespace, keyword });
        setConfigMaps(res.items || []);
      } else {
        const res = await invokeRPC<{ items: SecretSummary[] }>('k8s/secrets/list', { connectionId, namespace, keyword });
        setSecrets(res.items || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, tab, namespace, keyword]);

  useEffect(() => {
    void load();
  }, [load, refreshTick]);

  const openConfigMap = async (cm: ConfigMapSummary) => {
    try {
      const res = await invokeRPC<ConfigMapDetail>('k8s/configmaps/get', {
        connectionId,
        namespace: cm.namespace,
        name: cm.name,
      });
      setCmDetail(res);
      setCmDraft({ ...(res.data || {}) });
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveCm = () => {
    if (!cmDetail) return;
    Modal.confirm({
      title: isEn ? `Save ConfigMap ${cmDetail.name}?` : `确认保存 ConfigMap ${cmDetail.name}？`,
      content: isEn ? 'Changes apply immediately in the cluster.' : '修改将立即写入集群对应 ConfigMap。',
      onOk: async () => {
        setSavingCm(true);
        try {
          await invokeRPC('k8s/configmaps/update', {
            connectionId,
            namespace: cmDetail.namespace,
            name: cmDetail.name,
            data: cmDraft,
          });
          message.success(isEn ? 'ConfigMap saved' : 'ConfigMap 已保存');
          setCmDetail(null);
          void load();
        } catch (err) {
          message.error(err instanceof Error ? err.message : String(err));
        } finally {
          setSavingCm(false);
        }
      },
    });
  };

  const openSecret = async (sec: SecretSummary) => {
    setRevealedKeys({});
    try {
      const res = await invokeRPC<SecretDetail>('k8s/secrets/get', {
        connectionId,
        namespace: sec.namespace,
        name: sec.name,
      });
      setSecretDetail(res);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    }
  };

  const closeSecret = () => {
    setSecretDetail(null);
    setRevealedKeys({});
  };

  return (
    <Flex vertical gap={SPACE.sm}>
      <PageHeader
        title={isEn ? 'Configs & Secrets' : '配置与密钥'}
        subtitle={isEn ? 'Manage ConfigMaps (CRUD) and inspect Secrets with TLS expiry warnings and masked values.' : '新建/编辑 ConfigMap；Secret 默认掩码并自动解析 TLS 证书过期预警。'}
        extra={
          tab === 'configmaps' && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => { cmForm.setFieldsValue({ namespace: namespace || 'default' }); setCreateCmOpen(true); }}>
              {isEn ? 'New ConfigMap' : '新建 ConfigMap'}
            </Button>
          )
        }
      />
      {error && <Alert type="error" showIcon message={error} />}

      <Tabs
        className="k8s-view-tabs"
        activeKey={tab}
        onChange={(k) => setTab(k as 'configmaps' | 'secrets')}
        items={[{ key: 'configmaps', label: 'ConfigMaps' }, { key: 'secrets', label: 'Secrets' }]}
      />

      <div className="k8s-filter-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder={isEn ? 'Filter by name...' : '按名称搜索...'}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          style={{ width: 260 }}
        />
      </div>

      {tab === 'configmaps' ? (
        <Table
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={configMaps}
          scroll={{ x: 780 }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 220, ellipsis: true, render: (v: string, r) => <a className="mono-text" onClick={() => void openConfigMap(r)}>{v}</a> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
            { title: 'Keys', dataIndex: 'keyCount', width: 80 },
            { title: isEn ? 'Key Preview' : '键列表', dataIndex: 'keys', width: 200, ellipsis: true, render: (ks: string[]) => (ks || []).join(', ') || '-' },
            { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 70, render: formatAge },
            {
              title: isEn ? 'Actions' : '操作',
              width: 120,
              render: (_, r) => (
                <Space size={4}>
                  <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'ConfigMap', namespace: r.namespace, name: r.name })}>YAML</button>
                </Space>
              ),
            },
          ]}
        />
      ) : (
        <Table
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={secrets}
          scroll={{ x: 820 }}
          pagination={{ pageSize: 20 }}
          columns={[
            { title: isEn ? 'Name' : '名称', dataIndex: 'name', width: 230, ellipsis: true, render: (v: string, r) => <a className="mono-text" onClick={() => void openSecret(r)}>{v}</a> },
            { title: 'Namespace', dataIndex: 'namespace', width: 130, ellipsis: true },
            { title: isEn ? 'Type' : '类型', dataIndex: 'type', width: 200, ellipsis: true, render: (v: string) => <Tag>{v}</Tag> },
            {
              title: isEn ? 'TLS Expiry' : 'TLS 证书状态',
              width: 150,
              render: (_, r) => {
                if (!r.tlsCertExpiry) return '-';
                const days = r.tlsDaysRemaining ?? 0;
                const color = r.tlsExpired ? 'error' : days <= 30 ? 'warning' : 'success';
                return <Tag color={color}>{r.tlsExpired ? (isEn ? 'Expired' : '已过期') : `${days}d`}</Tag>;
              },
            },
            { title: 'Keys', dataIndex: 'keyCount', width: 75 },
            { title: isEn ? 'Age' : '存活', dataIndex: 'creationTimestamp', width: 70, render: formatAge },
            {
              title: isEn ? 'Actions' : '操作',
              width: 120,
              render: (_, r) => (
                <Space size={4}>
                  <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'Secret', namespace: r.namespace, name: r.name })}>YAML</button>
                </Space>
              ),
            },
          ]}
        />
      )}

      <Drawer
        width={700}
        open={Boolean(cmDetail)}
        onClose={() => setCmDetail(null)}
        title={cmDetail ? `ConfigMap · ${cmDetail.namespace}/${cmDetail.name}` : ''}
        extra={<Button type="primary" loading={savingCm} onClick={handleSaveCm}>{isEn ? 'Save' : '保存'}</Button>}
      >
        <Flex vertical gap={14}>
          <Space size={6}>
            <Input
              size="small"
              placeholder={isEn ? 'New key name...' : '新增 Key 名称...'}
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              style={{ width: 240 }}
            />
            <Button
              size="small"
              icon={<PlusOutlined />}
              disabled={!newKeyName.trim()}
              onClick={() => {
                const k = newKeyName.trim();
                if (!(k in cmDraft)) setCmDraft((prev) => ({ ...prev, [k]: '' }));
                setNewKeyName('');
              }}
            >
              {isEn ? 'Add Key' : '添加 Key'}
            </Button>
          </Space>
          {Object.keys(cmDraft).map((k) => (
            <div key={k}>
              <Flex justify="space-between" align="center" style={{ marginBottom: 4 }}>
                <Typography.Text strong className="mono-text">{k}</Typography.Text>
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => setCmDraft((prev) => { const n = { ...prev }; delete n[k]; return n; })}
                />
              </Flex>
              <Input.TextArea
                className="k8s-yaml-editor"
                autoSize={{ minRows: 2, maxRows: 12 }}
                value={cmDraft[k]}
                onChange={(e) => setCmDraft((prev) => ({ ...prev, [k]: e.target.value }))}
              />
            </div>
          ))}
        </Flex>
      </Drawer>

      <Modal
        open={createCmOpen}
        title={isEn ? 'Create ConfigMap' : '新建 ConfigMap'}
        onCancel={() => setCreateCmOpen(false)}
        onOk={() => void handleCreateCm()}
      >
        <Form form={cmForm} layout="vertical">
          <Form.Item name="namespace" label="Namespace" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="name" label={isEn ? 'Name' : '名称'} rules={[{ required: true }]}>
            <Input placeholder="app-config" />
          </Form.Item>
        </Form>
      </Modal>

      <Drawer
        width={700}
        open={Boolean(secretDetail)}
        onClose={closeSecret}
        title={secretDetail ? `Secret · ${secretDetail.namespace}/${secretDetail.name}` : ''}
        extra={
          <Space size={6}>
            <Switch size="small" checked={decodeB64} onChange={setDecodeB64} />
            <Typography.Text style={{ fontSize: 12 }}>{isEn ? 'Base64 decode' : 'Base64 解码'}</Typography.Text>
          </Space>
        }
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 14 }}
          message={
            isEn
              ? 'All values are masked by default. Revealed text lives strictly in memory and clears when closing this drawer.'
              : '所有 Secret 值默认掩码；显隐内容仅存于当前组件内存，关闭抽屉即刻清除，绝不写入日志或缓存。'
          }
        />
        <Flex vertical gap={12}>
          {Object.entries(secretDetail?.data || {}).map(([k, v]) => {
            const shown = Boolean(revealedKeys[k]);
            const displayVal = shown ? (decodeB64 ? decodeBase64Safe(v) : v) : '••••••••••••';
            return (
              <Flex key={k} vertical gap={4} style={{ border: '1px solid var(--k8s-border-subtle)', borderRadius: 8, padding: 10 }}>
                <Flex justify="space-between" align="center">
                  <Typography.Text strong className="mono-text">{k}</Typography.Text>
                  <Button
                    size="small"
                    icon={shown ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                    onClick={() => setRevealedKeys((prev) => ({ ...prev, [k]: !prev[k] }))}
                  >
                    {shown ? (isEn ? 'Hide' : '隐藏') : (isEn ? 'Reveal' : '显示')}
                  </Button>
                </Flex>
                <div className="mono-text" style={{ fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-all', color: shown ? 'var(--k8s-text-primary)' : 'var(--k8s-text-tertiary)' }}>
                  {displayVal}
                </div>
              </Flex>
            );
          })}
        </Flex>
      </Drawer>
    </Flex>
  );
};
