import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Descriptions,
  Flex,
  Input,
  Modal,
  Segmented,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  CloseOutlined,
  CodeOutlined,
  ImportOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import type { LocaleKey } from '../i18n/messages';
import type { ConfigMapDetail } from '../types/k8s';
import { formatAge } from '../utils/format';
import { parsePropertiesText } from '../utils/propertiesParser';
import { YamlCodeEditor } from './YamlCodeEditor';

interface ConfigMapEditorModalProps {
  open: boolean;
  connectionId: string;
  locale: LocaleKey;
  detail: ConfigMapDetail | null;
  loading?: boolean;
  targetMeta?: { namespace: string; name: string } | null;
  onClose: () => void;
  onSaved: () => void;
  onOpenYaml: (target: { kind: string; namespace: string; name: string }) => void;
}

export const ConfigMapEditorModal: React.FC<ConfigMapEditorModalProps> = ({
  open,
  connectionId,
  locale,
  detail,
  loading,
  targetMeta,
  onClose,
  onSaved,
  onOpenYaml,
}) => {
  const isEn = locale === 'en';
  const [section, setSection] = useState<'metadata' | 'data'>('data');
  const [editMode, setEditMode] = useState<'tabs' | 'form'>('tabs');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [activeKey, setActiveKey] = useState('');
  const [saving, setSaving] = useState(false);

  const [addKeyOpen, setAddKeyOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  useEffect(() => {
    if (open && detail) {
      const copy = { ...(detail.data || {}) };
      setDraft(copy);
      setSection('data');
      setEditMode('tabs');
      setActiveKey(Object.keys(copy)[0] || '');
    }
  }, [open, detail]);

  const keys = Object.keys(draft);
  const isImmutable = Boolean(detail?.immutable);

  const handleAddKey = () => {
    const trimmed = newKeyName.trim();
    if (!trimmed) return;
    if (!(trimmed in draft)) {
      setDraft((prev) => ({ ...prev, [trimmed]: '' }));
    }
    setActiveKey(trimmed);
    setNewKeyName('');
    setAddKeyOpen(false);
  };

  const handleDeleteKey = (keyToRemove: string) => {
    setDraft((prev) => {
      const next = { ...prev };
      delete next[keyToRemove];
      if (activeKey === keyToRemove) {
        setActiveKey(Object.keys(next)[0] || '');
      }
      return next;
    });
  };

  const handleImportProperties = () => {
    const parsed = parsePropertiesText(importText);
    const count = Object.keys(parsed).length;
    if (count === 0) {
      message.warning(isEn ? 'No valid key=value entries found.' : '未识别到有效的 key=value 配置项。');
      return;
    }
    setDraft((prev) => ({ ...prev, ...parsed }));
    setActiveKey((prev) => prev || Object.keys(parsed)[0]);
    setImportOpen(false);
    setImportText('');
    message.success(isEn ? `Imported ${count} entries` : `已导入 ${count} 个条目`);
  };

  const handleSave = () => {
    if (!detail) return;
    Modal.confirm({
      title: isEn ? `Save ConfigMap ${detail.name}?` : `确认保存 ConfigMap ${detail.name}？`,
      content: isEn ? 'Changes apply immediately in the cluster.' : '修改将立即写入集群对应 ConfigMap。',
      onOk: async () => {
        setSaving(true);
        try {
          await invokeRPC('k8s/configmaps/update', {
            connectionId,
            namespace: detail.namespace,
            name: detail.name,
            data: draft,
          });
          message.success(isEn ? 'ConfigMap saved' : 'ConfigMap 已保存');
          onSaved();
          onClose();
        } catch (err) {
          message.error(err instanceof Error ? err.message : String(err));
        } finally {
          setSaving(false);
        }
      },
    });
  };

  return (
    <>
      <Modal
        open={open && (Boolean(detail) || Boolean(loading))}
        onCancel={onClose}
        width={1040}
        centered
        className="k8s-cm-modal"
        title={
          detail ? (
            <Flex align="center" justify="space-between" gap={12} style={{ paddingRight: 28 }}>
              <Space size={8}>
                <span className="k8s-section-accent" />
                <span className="mono-text">{`ConfigMap: ${detail.namespace} / ${detail.name}`}</span>
                {isImmutable && <Tag color="warning" style={{ margin: 0 }}>Immutable</Tag>}
              </Space>
              <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                {`${isEn ? 'Created' : '创建时间'}: ${formatAge(detail.creationTimestamp)}`}
              </Typography.Text>
            </Flex>
          ) : targetMeta ? (
            <Space size={8}>
              <span className="k8s-section-accent" />
              <span className="mono-text">{`ConfigMap: ${targetMeta.namespace} / ${targetMeta.name}`}</span>
            </Space>
          ) : null
        }
        footer={
          detail ? (
            <Flex align="center" justify="space-between">
              <Button
                icon={<CodeOutlined />}
                onClick={() => {
                  onClose();
                  onOpenYaml({ kind: 'ConfigMap', namespace: detail.namespace, name: detail.name });
                }}
              >
                {isEn ? 'Preview/Edit YAML' : '查看 / 编辑 YAML'}
              </Button>
              <Space size={8}>
                <Button onClick={onClose}>{isEn ? 'Cancel' : '取消'}</Button>
                <Button type="primary" loading={saving} disabled={isImmutable} onClick={handleSave}>
                  {isEn ? 'Save' : '保存'}
                </Button>
              </Space>
            </Flex>
          ) : null
        }
      >
        {loading && !detail ? (
          <div style={{ textAlign: 'center', padding: '72px 0' }}><Spin /></div>
        ) : detail ? (
          <Spin spinning={Boolean(loading)}>
          <div className="k8s-cm-shell">
            {/* Left Section Rail */}
            <div className="k8s-cm-rail">
              <button
                type="button"
                className={`k8s-cm-rail-item ${section === 'metadata' ? 'k8s-cm-rail-item--active' : ''}`}
                onClick={() => setSection('metadata')}
              >
                {isEn ? 'Metadata' : '元数据'}
              </button>
              <button
                type="button"
                className={`k8s-cm-rail-item ${section === 'data' ? 'k8s-cm-rail-item--active' : ''}`}
                onClick={() => setSection('data')}
              >
                {isEn ? 'Data' : '数据'}
              </button>
            </div>

            {/* Right Workspace */}
            <div className="k8s-cm-body">
              {isImmutable && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 10 }}
                  message={isEn ? 'This ConfigMap is immutable and cannot be modified.' : '该 ConfigMap 已标记为不可修改（Immutable），当前仅支持只读浏览。'}
                />
              )}

              {section === 'metadata' ? (
                <Descriptions size="small" bordered column={2}>
                  <Descriptions.Item label={isEn ? 'Namespace' : '命名空间'}><span className="mono-text">{detail.namespace}</span></Descriptions.Item>
                  <Descriptions.Item label={isEn ? 'Name' : '名称'}><span className="mono-text">{detail.name}</span></Descriptions.Item>
                  <Descriptions.Item label="ResourceVersion"><span className="mono-text">{detail.resourceVersion || '-'}</span></Descriptions.Item>
                  <Descriptions.Item label={isEn ? 'Immutable' : '不可修改'}>
                    {isImmutable ? (isEn ? 'true' : '是 (true)') : (isEn ? 'false' : '否 (false)')}
                  </Descriptions.Item>
                  <Descriptions.Item label={isEn ? 'Labels' : '标签 (Labels)'} span={2}>
                    <Space wrap size={[4, 4]}>
                      {Object.entries(detail.labels || {}).map(([k, v]) => (
                        <Tooltip key={k} title={`${k}=${v}`}>
                          <Tag className="mono-text k8s-ellipsis-tag">{`${k}=${v}`}</Tag>
                        </Tooltip>
                      ))}
                      {Object.keys(detail.labels || {}).length === 0 && '-'}
                    </Space>
                  </Descriptions.Item>
                </Descriptions>
              ) : (
                <Flex vertical gap={10} style={{ height: '100%' }}>
                  <Flex align="center" justify="space-between" wrap gap={8}>
                    <Segmented
                      size="small"
                      value={editMode}
                      onChange={(v) => setEditMode(v as 'tabs' | 'form')}
                      options={[
                        { value: 'form', label: isEn ? 'Entry Mode' : '条目模式' },
                        { value: 'tabs', label: isEn ? 'Tab Mode' : '标签页模式' },
                      ]}
                    />
                    {!isImmutable && (
                      <Button size="small" icon={<ImportOutlined />} onClick={() => setImportOpen(true)}>
                        {isEn ? 'Paste from .properties / .ini' : '从 .properties / .ini 粘贴导入'}
                      </Button>
                    )}
                  </Flex>

                  {editMode === 'tabs' ? (
                    <div className="k8s-cm-tabs-layout">
                      <div className="k8s-cm-key-list">
                        {keys.map((k) => (
                          <div
                            key={k}
                            role="button"
                            tabIndex={0}
                            className={`k8s-cm-key-tab ${activeKey === k ? 'k8s-cm-key-tab--active' : ''}`}
                            onClick={() => setActiveKey(k)}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setActiveKey(k); }}
                          >
                            <span className="mono-text k8s-cm-key-name" title={k}>{k}</span>
                            {!isImmutable && (
                              <button
                                type="button"
                                className="k8s-cm-key-del"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteKey(k);
                                }}
                                aria-label={isEn ? 'Remove key' : '删除条目'}
                              >
                                <CloseOutlined />
                              </button>
                            )}
                          </div>
                        ))}
                        {!isImmutable && (
                          <Button
                            size="small"
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={() => { setNewKeyName(''); setAddKeyOpen(true); }}
                            style={{ marginTop: 6 }}
                          >
                            {isEn ? 'Add Entry' : '添加条目'}
                          </Button>
                        )}
                      </div>

                      <div className="k8s-cm-editor-pane">
                        {activeKey && activeKey in draft ? (
                          <YamlCodeEditor
                            value={draft[activeKey] ?? ''}
                            readOnly={isImmutable}
                            height={440}
                            locale={locale}
                            onChange={(val) => setDraft((prev) => ({ ...prev, [activeKey]: val }))}
                          />
                        ) : (
                          <Flex align="center" justify="center" style={{ height: 260, color: 'var(--k8s-text-tertiary)' }}>
                            {isEn ? 'No entries yet. Click "Add Entry" to create one.' : '暂无数据条目，点击左侧「添加条目」新增。'}
                          </Flex>
                        )}
                      </div>
                    </div>
                  ) : (
                    <Flex vertical gap={10} style={{ maxHeight: 440, overflowY: 'auto', paddingRight: 4 }}>
                      {!isImmutable && (
                        <Button
                          size="small"
                          icon={<PlusOutlined />}
                          onClick={() => { setNewKeyName(''); setAddKeyOpen(true); }}
                          style={{ alignSelf: 'flex-start' }}
                        >
                          {isEn ? 'Add Entry' : '添加条目'}
                        </Button>
                      )}
                      {keys.map((k) => (
                        <div key={k} className="k8s-cm-entry-card">
                          <Flex justify="space-between" align="center" style={{ marginBottom: 4 }}>
                            <Typography.Text strong className="mono-text">{k}</Typography.Text>
                            {!isImmutable && (
                              <Button size="small" type="text" danger icon={<CloseOutlined />} onClick={() => handleDeleteKey(k)} />
                            )}
                          </Flex>
                          <Input.TextArea
                            className="k8s-yaml-editor"
                            readOnly={isImmutable}
                            autoSize={{ minRows: 2, maxRows: 10 }}
                            value={draft[k]}
                            onChange={(e) => setDraft((prev) => ({ ...prev, [k]: e.target.value }))}
                          />
                        </div>
                      ))}
                    </Flex>
                  )}
                </Flex>
              )}
            </div>
          </div>
          </Spin>
        ) : null}
      </Modal>

      <Modal
        open={addKeyOpen}
        title={isEn ? 'Add ConfigMap Entry' : '添加 ConfigMap 条目'}
        onCancel={() => setAddKeyOpen(false)}
        onOk={handleAddKey}
      >
        <Input
          autoFocus
          className="mono-text"
          placeholder="application.yaml / default.conf"
          value={newKeyName}
          onChange={(e) => setNewKeyName(e.target.value)}
          onPressEnter={handleAddKey}
        />
      </Modal>

      <Modal
        open={importOpen}
        width={620}
        title={isEn ? 'Paste from .properties / .ini' : '从 .properties / .ini 粘贴导入'}
        onCancel={() => setImportOpen(false)}
        onOk={handleImportProperties}
      >
        <Input.TextArea
          className="k8s-yaml-editor"
          rows={10}
          placeholder={'# Example\nAPP_ENV=production\nAPI_PORT=8080'}
          value={importText}
          onChange={(e) => setImportText(e.target.value)}
        />
      </Modal>
    </>
  );
};
