import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Drawer,
  Flex,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import { EyeInvisibleOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { ConfigMapEditorModal } from '../components/ConfigMapEditorModal';
import { PageHeader } from '../components/PageHeader';
import { TermTag } from '../components/TermTag';
import { useWorkbench } from '../context/WorkbenchContext';
import { SPACE } from '../theme/theme';
import type { ConfigMapDetail, ConfigMapSummary, SecretDetail, SecretSummary } from '../types/k8s';
import { decodeBase64Safe, formatAge } from '../utils/format';
import { describeSecretType } from '../utils/k8sTerms';
import { compareAge, compareBoolean, compareNumber, compareStringList, compareText, compareTLSExpiry } from '../utils/tableSort';

export const ConfigsPage: React.FC = () => {
  const { connectionId, namespace, refreshTick, locale, openYaml, openCreateResource } = useWorkbench();
  const isEn = locale === 'en';
  const [tab, setTab] = useState<'configmaps' | 'secrets'>('configmaps');
  const [keyword, setKeyword] = useState('');
  const [secretTypeFilter, setSecretTypeFilter] = useState('all');
  const [configMaps, setConfigMaps] = useState<ConfigMapSummary[]>([]);
  const [secrets, setSecrets] = useState<SecretSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // ConfigMap split-pane editor modal
  const [cmTarget, setCmTarget] = useState<ConfigMapSummary | null>(null);
  const [cmDetail, setCmDetail] = useState<ConfigMapDetail | null>(null);
  const [cmLoading, setCmLoading] = useState(false);
  const [createCmOpen, setCreateCmOpen] = useState(false);
  const [creatingCm, setCreatingCm] = useState(false);
  const [cmForm] = Form.useForm();

  const handleCreateCm = async () => {
    const vals = await cmForm.validateFields();
    setCreatingCm(true);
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
    } finally {
      setCreatingCm(false);
    }
  };

  // Secret drawer (values masked by default, memory-only reveal!)
  const [secretTarget, setSecretTarget] = useState<SecretSummary | null>(null);
  const [secretDetail, setSecretDetail] = useState<SecretDetail | null>(null);
  const [secretLoading, setSecretLoading] = useState(false);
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
    setCmTarget(cm);
    setCmDetail(null);
    setCmLoading(true);
    try {
      const res = await invokeRPC<ConfigMapDetail>('k8s/configmaps/get', {
        connectionId,
        namespace: cm.namespace,
        name: cm.name,
      });
      setCmDetail(res);
    } catch (err) {
      setCmTarget(null);
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCmLoading(false);
    }
  };

  const visibleSecrets = secretTypeFilter === 'all'
    ? secrets
    : secrets.filter((s) => s.type === secretTypeFilter);

  const openSecret = async (sec: SecretSummary) => {
    setRevealedKeys({});
    setSecretTarget(sec);
    setSecretDetail(null);
    setSecretLoading(true);
    try {
      const res = await invokeRPC<SecretDetail>('k8s/secrets/get', {
        connectionId,
        namespace: sec.namespace,
        name: sec.name,
      });
      setSecretDetail(res);
    } catch (err) {
      setSecretTarget(null);
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSecretLoading(false);
    }
  };

  const closeSecret = () => {
    setSecretTarget(null);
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
        items={[
          { key: 'configmaps', label: isEn ? 'ConfigMaps' : '配置项 (ConfigMaps)' },
          { key: 'secrets', label: isEn ? 'Secrets' : '密钥 (Secrets)' },
        ]}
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
        {tab === 'secrets' && (
          <Select
            size="middle"
            value={secretTypeFilter}
            onChange={setSecretTypeFilter}
            style={{ width: 240 }}
            options={[
              { value: 'all', label: isEn ? 'All Types' : '全部类型' },
              { value: 'Opaque', label: isEn ? 'Opaque' : '通用密钥 (Opaque)' },
              { value: 'kubernetes.io/tls', label: isEn ? 'TLS Certificate' : 'TLS 证书 (tls)' },
              { value: 'kubernetes.io/dockerconfigjson', label: isEn ? 'Docker Registry Auth' : '镜像仓库凭证 (dockerconfigjson)' },
              { value: 'kubernetes.io/service-account-token', label: isEn ? 'ServiceAccount Token' : '服务账号令牌 (SA Token)' },
            ]}
          />
        )}
        <Button style={{ marginLeft: 'auto' }} icon={<PlusOutlined />} onClick={openCreateResource}>
          {isEn ? 'Create YAML' : 'YAML 新建'}
        </Button>
      </div>

      {tab === 'configmaps' ? (
        <Table<ConfigMapSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={configMaps}
          scroll={{ x: 960 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 220,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string, r) => <a className="mono-text" onClick={() => void openConfigMap(r)}>{v}</a>,
            },
            {
              title: isEn ? 'Namespace' : '命名空间',
              dataIndex: 'namespace',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.namespace, b.namespace),
            },
            {
              title: isEn ? 'Immutable' : '不可修改',
              dataIndex: 'immutable',
              width: 95,
              sorter: (a, b) => compareBoolean(a.immutable, b.immutable),
              render: (v?: boolean) => (v ? <Tag color="warning">{isEn ? 'Yes' : '不可修改'}</Tag> : '-'),
            },
            {
              title: isEn ? 'Keys' : '键数',
              dataIndex: 'keyCount',
              width: 90,
              sorter: (a, b) => compareNumber(a.keyCount, b.keyCount),
            },
            {
              title: isEn ? 'Key Preview' : '键列表',
              dataIndex: 'keys',
              width: 200,
              ellipsis: true,
              sorter: (a, b) => compareStringList(a.keys, b.keys),
              render: (ks: string[]) => (ks || []).join(', ') || '-',
            },
            {
              title: isEn ? 'Age' : '存活',
              dataIndex: 'creationTimestamp',
              width: 85,
              sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
              render: formatAge,
            },
            {
              title: isEn ? 'Actions' : '操作',
              width: 140,
              render: (_, r) => (
                <Space size={4}>
                  <button type="button" className="k8s-action-btn k8s-action-btn--primary" onClick={() => void openConfigMap(r)}>
                    {isEn ? 'Edit' : '编辑'}
                  </button>
                  <button type="button" className="k8s-action-btn" onClick={() => openYaml({ kind: 'ConfigMap', namespace: r.namespace, name: r.name })}>YAML</button>
                </Space>
              ),
            },
          ]}
        />
      ) : (
        <Table<SecretSummary>
          size="middle"
          rowKey={(r) => `${r.namespace}/${r.name}`}
          loading={loading}
          dataSource={visibleSecrets}
          scroll={{ x: 1120 }}
          pagination={{ pageSize: 20 }}
          columns={[
            {
              title: isEn ? 'Name' : '名称',
              dataIndex: 'name',
              width: 230,
              ellipsis: true,
              sorter: (a, b) => compareText(a.name, b.name),
              render: (v: string, r) => <a className="mono-text" onClick={() => void openSecret(r)}>{v}</a>,
            },
            {
              title: isEn ? 'Namespace' : '命名空间',
              dataIndex: 'namespace',
              width: 130,
              ellipsis: true,
              sorter: (a, b) => compareText(a.namespace, b.namespace),
            },
            {
              title: isEn ? 'Type' : '类型',
              dataIndex: 'type',
              width: 200,
              ellipsis: true,
              sorter: (a, b) => compareText(a.type, b.type),
              render: (v: string) => <TermTag term={describeSecretType(v)} isEn={isEn} />,
            },
            {
              title: isEn ? 'Immutable' : '不可修改',
              dataIndex: 'immutable',
              width: 95,
              sorter: (a, b) => compareBoolean(a.immutable, b.immutable),
              render: (v?: boolean) => (v ? <Tag color="warning">{isEn ? 'Yes' : '不可修改'}</Tag> : '-'),
            },
            {
              title: isEn ? 'TLS Expiry' : 'TLS 证书状态',
              width: 155,
              sorter: (a, b) => compareTLSExpiry(a, b),
              render: (_, r) => {
                if (!r.tlsCertExpiry) return '-';
                const days = r.tlsDaysRemaining ?? 0;
                const color = r.tlsExpired ? 'error' : days <= 30 ? 'warning' : 'success';
                return <Tag color={color}>{r.tlsExpired ? (isEn ? 'Expired' : '已过期') : (isEn ? `${days}d` : `剩余 ${days} 天`)}</Tag>;
              },
            },
            {
              title: isEn ? 'Keys' : '键数',
              dataIndex: 'keyCount',
              width: 90,
              sorter: (a, b) => compareNumber(a.keyCount, b.keyCount),
            },
            {
              title: isEn ? 'Age' : '存活',
              dataIndex: 'creationTimestamp',
              width: 85,
              sorter: (a, b) => compareAge(a.creationTimestamp, b.creationTimestamp),
              render: formatAge,
            },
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

      <ConfigMapEditorModal
        open={Boolean(cmTarget)}
        connectionId={connectionId}
        locale={locale}
        detail={cmDetail}
        loading={cmLoading}
        targetMeta={cmTarget}
        onClose={() => { setCmTarget(null); setCmDetail(null); }}
        onSaved={() => void load()}
        onOpenYaml={(target) => openYaml(target)}
      />

      <Modal
        open={createCmOpen}
        title={isEn ? 'Create ConfigMap' : '新建 ConfigMap'}
        onCancel={() => setCreateCmOpen(false)}
        confirmLoading={creatingCm}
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
        width="min(920px, 88vw)"
        open={Boolean(secretTarget)}
        onClose={closeSecret}
        title={secretDetail ? `Secret · ${secretDetail.namespace}/${secretDetail.name}` : secretTarget ? `Secret · ${secretTarget.namespace}/${secretTarget.name}` : ''}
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
        {secretLoading && !secretDetail ? (
          <div style={{ textAlign: 'center', padding: 48 }}><Spin /></div>
        ) : (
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
        )}
      </Drawer>
    </Flex>
  );
};
