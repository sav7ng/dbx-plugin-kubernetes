import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Flex,
  Input,
  InputNumber,
  Modal,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import type { LocaleKey } from '../i18n/messages';
import type {
  BatchItemResult,
  BatchOperationResult,
  HPASummary,
  HPAUpdateItem,
} from '../types/k8s';

interface BatchUpdateHpaModalProps {
  open: boolean;
  connectionId: string;
  locale: LocaleKey;
  items: HPASummary[];
  onClose: () => void;
  onUpdated: () => void;
}

interface HpaDraftRow {
  key: string;
  namespace: string;
  name: string;
  targetRef: string;
  origMin: number;
  origMax: number;
  origCpu?: number;
  origMem?: number;
  minReplicas: number | null;
  maxReplicas: number | null;
  cpuTargetUtilization: number | null;
  memoryTargetUtilization: number | null;
}

function isRowDirty(row: HpaDraftRow): boolean {
  return (
    (row.minReplicas !== null && row.minReplicas !== row.origMin) ||
    (row.maxReplicas !== null && row.maxReplicas !== row.origMax) ||
    (row.cpuTargetUtilization !== null && row.cpuTargetUtilization !== (row.origCpu ?? null)) ||
    (row.memoryTargetUtilization !== null && row.memoryTargetUtilization !== (row.origMem ?? null))
  );
}

function getRowValidationError(row: HpaDraftRow, isEn: boolean): string | null {
  const effMin = row.minReplicas ?? row.origMin;
  const effMax = row.maxReplicas ?? row.origMax;
  if (row.minReplicas !== null && (row.minReplicas < 1 || row.minReplicas > 200)) {
    return isEn ? 'Min must be 1-200' : 'Min 范围 1-200';
  }
  if (row.maxReplicas !== null && (row.maxReplicas < 1 || row.maxReplicas > 200)) {
    return isEn ? 'Max must be 1-200' : 'Max 范围 1-200';
  }
  if (effMin > effMax) {
    return isEn ? 'Min > Max conflict' : 'Min > Max 冲突';
  }
  if (row.cpuTargetUtilization !== null && (row.cpuTargetUtilization < 1 || row.cpuTargetUtilization > 1000)) {
    return isEn ? 'CPU % must be 1-1000' : 'CPU % 范围 1-1000';
  }
  if (row.memoryTargetUtilization !== null && (row.memoryTargetUtilization < 1 || row.memoryTargetUtilization > 1000)) {
    return isEn ? 'Memory % must be 1-1000' : 'Memory % 范围 1-1000';
  }
  return null;
}

export const BatchUpdateHpaModal: React.FC<BatchUpdateHpaModalProps> = ({
  open,
  connectionId,
  locale,
  items,
  onClose,
  onUpdated,
}) => {
  const isEn = locale === 'en';
  const [rows, setRows] = useState<HpaDraftRow[]>([]);
  const [fillMin, setFillMin] = useState<number | null>(null);
  const [fillMax, setFillMax] = useState<number | null>(null);
  const [fillCpu, setFillCpu] = useState<number | null>(null);
  const [fillMem, setFillMem] = useState<number | null>(null);
  const [modalKeyword, setModalKeyword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [resultMap, setResultMap] = useState<Record<string, BatchItemResult>>({});
  const [summary, setSummary] = useState<{ succeeded: number; failed: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(
      items.map((it) => ({
        key: `${it.namespace}/${it.name}`,
        namespace: it.namespace,
        name: it.name,
        targetRef: it.targetRef,
        origMin: it.minReplicas,
        origMax: it.maxReplicas,
        origCpu: it.cpuTargetUtilization,
        origMem: it.memoryTargetUtilization,
        minReplicas: it.minReplicas,
        maxReplicas: it.maxReplicas,
        cpuTargetUtilization: it.cpuTargetUtilization ?? null,
        memoryTargetUtilization: it.memoryTargetUtilization ?? null,
      })),
    );
    setFillMin(null);
    setFillMax(null);
    setFillCpu(null);
    setFillMem(null);
    setModalKeyword('');
    setSubmitError('');
    setResultMap({});
    setSummary(null);
  }, [open, items]);

  const updateRow = (key: string, patch: Partial<HpaDraftRow>) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setResultMap((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleApplyFill = () => {
    if (fillMin === null && fillMax === null && fillCpu === null && fillMem === null) return;
    setRows((prev) =>
      prev.map((r) => ({
        ...r,
        minReplicas: fillMin !== null ? fillMin : r.minReplicas,
        maxReplicas: fillMax !== null ? fillMax : r.maxReplicas,
        cpuTargetUtilization: fillCpu !== null ? fillCpu : r.cpuTargetUtilization,
        memoryTargetUtilization: fillMem !== null ? fillMem : r.memoryTargetUtilization,
      })),
    );
    setResultMap({});
    setSummary(null);
  };

  const filteredRows = useMemo(() => {
    const kw = modalKeyword.trim().toLowerCase();
    if (!kw) return rows;
    return rows.filter(
      (r) =>
        `${r.namespace}/${r.name}`.toLowerCase().includes(kw) ||
        r.targetRef.toLowerCase().includes(kw),
    );
  }, [rows, modalKeyword]);

  const dirtyRows = useMemo(() => rows.filter(isRowDirty), [rows]);
  const hasInvalidDirty = useMemo(
    () => dirtyRows.some((r) => getRowValidationError(r, isEn) !== null),
    [dirtyRows, isEn],
  );

  const handleSubmit = async () => {
    if (dirtyRows.length === 0 || hasInvalidDirty) return;
    setSubmitting(true);
    setSubmitError('');
    setSummary(null);

    const payloadItems: HPAUpdateItem[] = dirtyRows.map((r) => {
      const it: HPAUpdateItem = { namespace: r.namespace, name: r.name };
      if (r.minReplicas !== null && r.minReplicas !== r.origMin) it.minReplicas = r.minReplicas;
      if (r.maxReplicas !== null && r.maxReplicas !== r.origMax) it.maxReplicas = r.maxReplicas;
      if (r.cpuTargetUtilization !== null && r.cpuTargetUtilization !== (r.origCpu ?? null)) {
        it.cpuTargetUtilization = r.cpuTargetUtilization;
      }
      if (r.memoryTargetUtilization !== null && r.memoryTargetUtilization !== (r.origMem ?? null)) {
        it.memoryTargetUtilization = r.memoryTargetUtilization;
      }
      return it;
    });

    try {
      if (payloadItems.length === 1) {
        const single = payloadItems[0];
        await invokeRPC('k8s/hpas/update', { connectionId, ...single });
        message.success(
          isEn
            ? `Updated HPA ${single.namespace}/${single.name}`
            : `已更新 HPA：${single.namespace}/${single.name}`,
        );
        onUpdated();
        onClose();
        return;
      }

      const res = await invokeRPC<BatchOperationResult>('k8s/hpas/batchUpdate', {
        connectionId,
        items: payloadItems,
      });
      const nextMap: Record<string, BatchItemResult> = {};
      for (const itemRes of res.results || []) {
        nextMap[`${itemRes.namespace}/${itemRes.name}`] = itemRes;
      }
      setResultMap(nextMap);
      setSummary({ succeeded: res.succeeded, failed: res.failed });

      if (res.succeeded > 0) {
        onUpdated();
      }
      if (res.failed === 0) {
        message.success(
          isEn ? `Updated ${res.succeeded} HPA(s)` : `成功更新 ${res.succeeded} 个 HPA`,
        );
        onClose();
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const isBatch = items.length > 1;

  return (
    <Modal
      open={open}
      width={940}
      onCancel={onClose}
      title={
        <Space size={8}>
          <span>
            {isBatch
              ? isEn
                ? `Batch Update HPAs (${items.length})`
                : `批量修改 HPA（${items.length}）`
              : isEn
                ? `Edit HPA · ${items[0]?.name || ''}`
                : `编辑 HPA · ${items[0]?.name || ''}`}
          </span>
        </Space>
      }
      footer={[
        <Button key="cancel" onClick={onClose}>
          {isEn ? 'Cancel' : '取消'}
        </Button>,
        <Button
          key="submit"
          type="primary"
          loading={submitting}
          disabled={dirtyRows.length === 0 || hasInvalidDirty}
          onClick={() => void handleSubmit()}
        >
          {isEn ? `Apply (${dirtyRows.length})` : `确认修改 (${dirtyRows.length})`}
        </Button>,
      ]}
    >
      <Flex vertical gap={12}>
        {isBatch && (
          <Card size="small" style={{ background: 'var(--k8s-bg-subcard)' }}>
            <Flex align="center" justify="space-between" wrap gap={10}>
              <Space size={12} wrap>
                <Typography.Text strong style={{ fontSize: 12 }}>
                  {isEn ? 'Quick Fill:' : '统一快速填充：'}
                </Typography.Text>
                <Space size={4}>
                  <span style={{ fontSize: 12 }}>Min</span>
                  <InputNumber size="small" min={1} max={200} style={{ width: 70 }} value={fillMin} onChange={setFillMin} placeholder="-" />
                </Space>
                <Space size={4}>
                  <span style={{ fontSize: 12 }}>Max</span>
                  <InputNumber size="small" min={1} max={200} style={{ width: 70 }} value={fillMax} onChange={setFillMax} placeholder="-" />
                </Space>
                <Space size={4}>
                  <span style={{ fontSize: 12 }}>CPU %</span>
                  <InputNumber size="small" min={1} max={1000} style={{ width: 76 }} value={fillCpu} onChange={setFillCpu} placeholder="-" />
                </Space>
                <Space size={4}>
                  <span style={{ fontSize: 12 }}>Mem %</span>
                  <InputNumber size="small" min={1} max={1000} style={{ width: 76 }} value={fillMem} onChange={setFillMem} placeholder="-" />
                </Space>
              </Space>
              <Button
                size="small"
                disabled={fillMin === null && fillMax === null && fillCpu === null && fillMem === null}
                onClick={handleApplyFill}
              >
                {isEn ? 'Apply to All' : '应用到全部'}
              </Button>
            </Flex>
          </Card>
        )}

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
            placeholder={isEn ? 'Filter selected HPAs...' : '筛选已选 HPA...'}
            value={modalKeyword}
            onChange={(e) => setModalKeyword(e.target.value)}
            style={{ width: 260 }}
          />
        )}

        <Table<HpaDraftRow>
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
          scroll={{ x: 860, y: 380 }}
          columns={[
            {
              title: isEn ? 'Namespace / Name' : '命名空间 / 名称',
              width: 210,
              ellipsis: true,
              render: (_, r) => (
                <Tooltip title={`${r.namespace}/${r.name}`}>
                  <span className="mono-text">{`${r.namespace}/${r.name}`}</span>
                </Tooltip>
              ),
            },
            {
              title: 'Target',
              dataIndex: 'targetRef',
              width: 150,
              ellipsis: true,
              render: (v: string) => (
                <Tooltip title={v}>
                  <Tag color="cyan" style={{ margin: 0 }}>{v}</Tag>
                </Tooltip>
              ),
            },
            {
              title: isEn ? 'Current' : '当前 Min/Max',
              width: 95,
              render: (_, r) => <span className="tabular-nums">{`${r.origMin} / ${r.origMax}`}</span>,
            },
            {
              title: isEn ? 'Target Min' : '目标 Min',
              width: 85,
              render: (_, r) => (
                <InputNumber
                  size="small"
                  min={1}
                  max={200}
                  style={{ width: 68 }}
                  value={r.minReplicas}
                  onChange={(v) => updateRow(r.key, { minReplicas: v })}
                />
              ),
            },
            {
              title: isEn ? 'Target Max' : '目标 Max',
              width: 85,
              render: (_, r) => (
                <InputNumber
                  size="small"
                  min={1}
                  max={200}
                  style={{ width: 68 }}
                  value={r.maxReplicas}
                  onChange={(v) => updateRow(r.key, { maxReplicas: v })}
                />
              ),
            },
            {
              title: 'CPU %',
              width: 85,
              render: (_, r) => (
                <InputNumber
                  size="small"
                  min={1}
                  max={1000}
                  style={{ width: 68 }}
                  value={r.cpuTargetUtilization}
                  placeholder={r.origCpu ? String(r.origCpu) : '-'}
                  onChange={(v) => updateRow(r.key, { cpuTargetUtilization: v })}
                />
              ),
            },
            {
              title: 'Mem %',
              width: 85,
              render: (_, r) => (
                <InputNumber
                  size="small"
                  min={1}
                  max={1000}
                  style={{ width: 68 }}
                  value={r.memoryTargetUtilization}
                  placeholder={r.origMem ? String(r.origMem) : '-'}
                  onChange={(v) => updateRow(r.key, { memoryTargetUtilization: v })}
                />
              ),
            },
            {
              title: isEn ? 'Status' : '状态',
              width: 110,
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
                if (!isRowDirty(r)) {
                  return <Tag>{isEn ? 'Unchanged' : '未变更'}</Tag>;
                }
                const err = getRowValidationError(r, isEn);
                if (err) {
                  return (
                    <Tooltip title={err}>
                      <Tag color="error">{err}</Tag>
                    </Tooltip>
                  );
                }
                return <Tag color="processing">{isEn ? 'Modified' : '待修改'}</Tag>;
              },
            },
          ]}
        />
      </Flex>
    </Modal>
  );
};
