import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Flex,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import type { LocaleKey } from '../i18n/messages';
import type {
  BatchItemResult,
  BatchOperationResult,
  BatchWorkloadImageItem,
  WorkloadContainerImage,
  WorkloadSummary,
} from '../types/k8s';
import { shortImage } from '../utils/format';
import { replaceImagePattern, replaceImageTag } from '../utils/imageReplace';

type ReplaceMode = 'tag' | 'replace' | 'unified';

interface BatchUpdateImageModalProps {
  open: boolean;
  connectionId: string;
  locale: LocaleKey;
  items: WorkloadSummary[];
  onClose: () => void;
  onUpdated: () => void;
}

interface ImageDraftRow {
  key: string;
  kind: WorkloadSummary['kind'];
  namespace: string;
  name: string;
  containers: WorkloadContainerImage[];
  selectedContainer: string;
  currentImage: string;
  targetImage: string;
}

export const BatchUpdateImageModal: React.FC<BatchUpdateImageModalProps> = ({
  open,
  connectionId,
  locale,
  items,
  onClose,
  onUpdated,
}) => {
  const isEn = locale === 'en';
  const [mode, setMode] = useState<ReplaceMode>('tag');
  const [newTag, setNewTag] = useState('');
  const [findText, setFindText] = useState('');
  const [replaceWith, setReplaceWith] = useState('');
  const [unifiedImage, setUnifiedImage] = useState('');

  const [rows, setRows] = useState<ImageDraftRow[]>([]);
  const [modalKeyword, setModalKeyword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [resultMap, setResultMap] = useState<Record<string, BatchItemResult>>({});
  const [summary, setSummary] = useState<{ succeeded: number; failed: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(
      items.map((it) => {
        const list =
          it.containers && it.containers.length > 0
            ? it.containers
            : (it.images || []).map((img, idx) => ({ name: idx === 0 ? '' : `container-${idx}`, image: img }));
        const first = list[0];
        const curImg = first?.image || it.images?.[0] || '';
        return {
          key: `${it.kind}/${it.namespace}/${it.name}`,
          kind: it.kind,
          namespace: it.namespace,
          name: it.name,
          containers: list,
          selectedContainer: first?.name || '',
          currentImage: curImg,
          targetImage: curImg,
        };
      }),
    );
    setMode('tag');
    setNewTag('');
    setFindText('');
    setReplaceWith('');
    setUnifiedImage('');
    setModalKeyword('');
    setSubmitError('');
    setResultMap({});
    setSummary(null);
  }, [open, items]);

  const updateRow = (key: string, patch: Partial<ImageDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setResultMap((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleApplyRule = () => {
    if (mode === 'tag') {
      if (!newTag.trim()) return;
      setRows((prev) =>
        prev.map((r) => ({ ...r, targetImage: replaceImageTag(r.currentImage, newTag) })),
      );
    } else if (mode === 'replace') {
      if (!findText) return;
      setRows((prev) =>
        prev.map((r) => ({
          ...r,
          targetImage: replaceImagePattern(r.currentImage, findText, replaceWith),
        })),
      );
    } else {
      if (!unifiedImage.trim()) return;
      const target = unifiedImage.trim();
      setRows((prev) => prev.map((r) => ({ ...r, targetImage: target })));
    }
    setResultMap({});
    setSummary(null);
  };

  const filteredRows = useMemo(() => {
    const kw = modalKeyword.trim().toLowerCase();
    if (!kw) return rows;
    return rows.filter(
      (r) =>
        `${r.namespace}/${r.name}`.toLowerCase().includes(kw) ||
        r.currentImage.toLowerCase().includes(kw) ||
        r.targetImage.toLowerCase().includes(kw),
    );
  }, [rows, modalKeyword]);

  const changedRows = useMemo(
    () =>
      rows.filter((r) => {
        const t = r.targetImage.trim();
        return t !== '' && t !== r.currentImage;
      }),
    [rows],
  );

  const hasEmptyTarget = useMemo(
    () => rows.some((r) => r.targetImage.trim() === ''),
    [rows],
  );

  const canApplyRule =
    (mode === 'tag' && newTag.trim().length > 0) ||
    (mode === 'replace' && findText.length > 0) ||
    (mode === 'unified' && unifiedImage.trim().length > 0);

  const handleSubmit = async () => {
    if (changedRows.length === 0 || hasEmptyTarget) return;
    setSubmitting(true);
    setSubmitError('');
    setSummary(null);

    const payloadItems: BatchWorkloadImageItem[] = changedRows.map((r) => ({
      kind: r.kind,
      namespace: r.namespace,
      name: r.name,
      container: r.selectedContainer || undefined,
      image: r.targetImage.trim(),
    }));

    try {
      const res = await invokeRPC<BatchOperationResult>('k8s/workloads/batchUpdateImage', {
        connectionId,
        items: payloadItems,
      });
      const nextMap: Record<string, BatchItemResult> = {};
      for (const itemRes of res.results || []) {
        nextMap[`${itemRes.kind || ''}/${itemRes.namespace}/${itemRes.name}`] = itemRes;
      }
      setResultMap(nextMap);
      setSummary({ succeeded: res.succeeded, failed: res.failed });

      if (res.succeeded > 0) {
        onUpdated();
      }
      if (res.failed === 0) {
        message.success(
          isEn
            ? `Submitted image updates for ${res.succeeded} workload(s)`
            : `已提交 ${res.succeeded} 个工作负载的镜像更新`,
        );
        onClose();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      width={1020}
      onCancel={onClose}
      title={
        isEn
          ? `Batch Update Images (${items.length})`
          : `批量修改镜像（${items.length}）`
      }
      footer={[
        <Button key="cancel" onClick={onClose}>
          {isEn ? 'Cancel' : '取消'}
        </Button>,
        <Button
          key="submit"
          type="primary"
          loading={submitting}
          disabled={changedRows.length === 0 || hasEmptyTarget}
          onClick={() => void handleSubmit()}
        >
          {isEn ? `Apply (${changedRows.length})` : `确认更新 (${changedRows.length})`}
        </Button>,
      ]}
    >
      <Flex vertical gap={12}>
        <Card size="small" style={{ background: 'var(--k8s-bg-subcard)' }}>
          <Flex align="center" justify="space-between" wrap gap={10}>
            <Space size={10} wrap>
              <Segmented
                size="small"
                value={mode}
                onChange={(v) => setMode(v as ReplaceMode)}
                options={[
                  { value: 'tag', label: isEn ? 'Replace Tag' : '仅替换 Tag' },
                  { value: 'replace', label: isEn ? 'Find & Replace' : '查找替换' },
                  { value: 'unified', label: isEn ? 'Unified Image' : '统一镜像' },
                ]}
              />
              {mode === 'tag' && (
                <Input
                  size="small"
                  style={{ width: 200 }}
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  onPressEnter={handleApplyRule}
                  placeholder={isEn ? 'New tag, e.g. v1.3.0' : '输入新 Tag，如 v1.3.0'}
                />
              )}
              {mode === 'replace' && (
                <>
                  <Input
                    size="small"
                    style={{ width: 190 }}
                    value={findText}
                    onChange={(e) => setFindText(e.target.value)}
                    placeholder={isEn ? 'Find text...' : '查找字符串...'}
                  />
                  <Input
                    size="small"
                    style={{ width: 190 }}
                    value={replaceWith}
                    onChange={(e) => setReplaceWith(e.target.value)}
                    onPressEnter={handleApplyRule}
                    placeholder={isEn ? 'Replace with...' : '替换为...'}
                  />
                </>
              )}
              {mode === 'unified' && (
                <Input
                  size="small"
                  style={{ width: 320 }}
                  value={unifiedImage}
                  onChange={(e) => setUnifiedImage(e.target.value)}
                  onPressEnter={handleApplyRule}
                  placeholder="registry.example.com/team/app:v1.3.0"
                />
              )}
            </Space>
            <Button size="small" disabled={!canApplyRule} onClick={handleApplyRule}>
              {isEn ? 'Apply to All' : '应用到全部'}
            </Button>
          </Flex>
        </Card>

        {submitError && <Alert type="error" showIcon message={submitError} />}
        {summary && (
          <Alert
            type={summary.failed === 0 ? 'success' : 'warning'}
            showIcon
            message={
              isEn
                ? `Completed: ${summary.succeeded} succeeded, ${summary.failed} failed. Inspect failed rows below.`
                : `执行完成：成功 ${summary.succeeded} 项，失败 ${summary.failed} 项，请在下方查看失败原因。`
            }
          />
        )}

        {rows.length > 10 && (
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined />}
            placeholder={isEn ? 'Filter selected workloads or images...' : '筛选已选工作负载或镜像...'}
            value={modalKeyword}
            onChange={(e) => setModalKeyword(e.target.value)}
            style={{ width: 280 }}
          />
        )}

        <Table<ImageDraftRow>
          size="small"
          rowKey="key"
          pagination={
            filteredRows.length > 50
              ? {
                  pageSize: 50,
                  showSizeChanger: true,
                  pageSizeOptions: ['20', '50', '100', '200'],
                  showTotal: (t) => (isEn ? `${t} items` : `共 ${t} 项`),
                }
              : false
          }
          dataSource={filteredRows}
          scroll={{ x: 940, y: 380 }}
          columns={[
            {
              title: isEn ? 'Namespace / Name' : '命名空间 / 名称',
              width: 210,
              ellipsis: true,
              render: (_, r) => (
                <Tooltip title={`${r.kind} · ${r.namespace}/${r.name}`}>
                  <span className="mono-text">{`${r.namespace}/${r.name}`}</span>
                </Tooltip>
              ),
            },
            {
              title: isEn ? 'Container' : '容器',
              width: 140,
              render: (_, r) =>
                r.containers.length > 0 && r.containers.some((c) => c.name) ? (
                  <Select
                    size="small"
                    style={{ width: '100%' }}
                    value={r.selectedContainer}
                    options={r.containers.map((c) => ({ value: c.name, label: c.name || '-' }))}
                    onChange={(val) => {
                      const found = r.containers.find((c) => c.name === val);
                      const nextImg = found?.image || r.currentImage;
                      updateRow(r.key, {
                        selectedContainer: val,
                        currentImage: nextImg,
                        targetImage: nextImg,
                      });
                    }}
                  />
                ) : (
                  <Tag style={{ margin: 0 }}>{isEn ? 'Default' : '默认'}</Tag>
                ),
            },
            {
              title: isEn ? 'Current Image' : '当前镜像',
              width: 190,
              ellipsis: true,
              render: (_, r) => (
                <Tooltip title={r.currentImage}>
                  <span className="mono-text">{shortImage(r.currentImage)}</span>
                </Tooltip>
              ),
            },
            {
              title: isEn ? 'Target Image' : '目标镜像',
              width: 300,
              render: (_, r) => (
                <Input
                  size="small"
                  className="mono-text"
                  value={r.targetImage}
                  status={r.targetImage.trim() === '' ? 'error' : undefined}
                  onChange={(e) => updateRow(r.key, { targetImage: e.target.value })}
                />
              ),
            },
            {
              title: isEn ? 'Status' : '状态',
              width: 100,
              render: (_, r) => {
                const res = resultMap[r.key];
                if (res) {
                  return res.success ? (
                    <Tag color="success">{isEn ? 'Success' : '成功'}</Tag>
                  ) : (
                    <Tooltip title={res.message}>
                      <Tag color="error">{isEn ? 'Failed' : '失败'}</Tag>
                    </Tooltip>
                  );
                }
                const trimmed = r.targetImage.trim();
                if (!trimmed) {
                  return <Tag color="error">{isEn ? 'Required' : '不能为空'}</Tag>;
                }
                if (trimmed === r.currentImage) {
                  return <Tag>{isEn ? 'Unchanged' : '未变更'}</Tag>;
                }
                return <Tag color="processing">{isEn ? 'Pending' : '待更新'}</Tag>;
              },
            },
          ]}
        />
      </Flex>
    </Modal>
  );
};
