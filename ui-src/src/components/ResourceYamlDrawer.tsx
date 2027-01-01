import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Drawer,
  Flex,
  Modal,
  Space,
  Switch,
  Tag,
  Typography,
  message,
} from 'antd';
import { CheckOutlined, CopyOutlined, EditOutlined, ReloadOutlined } from '@ant-design/icons';
import { copyText, invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { ResourceManifestResult } from '../types/k8s';
import { computeLineDiff, parseYamlObject, type DiffLine } from '../utils/yaml';
import { analyzeYamlLines, splitIndentSegments } from '../utils/yamlHighlight';
import { YamlCodeEditor } from './YamlCodeEditor';

export const ResourceYamlDrawer: React.FC = () => {
  const { connectionId, yamlTarget, closeYaml, locale, triggerRefresh } = useWorkbench();
  const isEn = locale === 'en';

  const [includeManaged, setIncludeManaged] = useState(false);
  const [originalYaml, setOriginalYaml] = useState('');
  const [draftYaml, setDraftYaml] = useState('');
  const [masked, setMasked] = useState(false);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState('');
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffData, setDiffData] = useState<{ added: number; removed: number; lines: DiffLine[]; parsed: Record<string, unknown> } | null>(null);
  const seqRef = useRef(0);

  const isSecret = yamlTarget?.kind?.toLowerCase() === 'secret';
  const isCustomResource = Boolean(yamlTarget?.group && yamlTarget?.version && yamlTarget?.plural);

  const fetchYaml = useCallback(async () => {
    if (!yamlTarget || !connectionId) return;
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = isCustomResource
        ? await invokeRPC<ResourceManifestResult>('k8s/crds/resourceYaml', {
            connectionId,
            group: yamlTarget.group,
            version: yamlTarget.version,
            plural: yamlTarget.plural,
            namespace: yamlTarget.namespace || '',
            name: yamlTarget.name,
            includeManagedFields: includeManaged,
          })
        : await invokeRPC<ResourceManifestResult>('k8s/resource/get', {
            connectionId,
            kind: yamlTarget.kind,
            namespace: yamlTarget.namespace || '',
            name: yamlTarget.name,
            includeManagedFields: includeManaged,
            maskSecrets: true,
          });
      if (seq !== seqRef.current) return;
      setOriginalYaml(res.yaml || '');
      setDraftYaml(res.yaml || '');
      setMasked(Boolean(res.masked));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, [yamlTarget, connectionId, includeManaged, isCustomResource]);

  useEffect(() => {
    if (!yamlTarget) {
      setEditing(false);
      setDiffOpen(false);
      setError('');
      return;
    }
    setEditing(Boolean(yamlTarget.editable && !isSecret && !isCustomResource));
    setOriginalYaml('');
    setDraftYaml('');
    void fetchYaml();
  }, [yamlTarget, isSecret, isCustomResource, fetchYaml]);

  const handleReviewDiff = () => {
    const parsed = parseYamlObject(draftYaml);
    if (!parsed.ok) {
      setError(`${isEn ? 'YAML syntax error' : 'YAML 语法校验失败'}: ${parsed.error}`);
      return;
    }
    setError('');
    const d = computeLineDiff(originalYaml, draftYaml);
    setDiffData({ ...d, parsed: parsed.value });
    setDiffOpen(true);
  };

  const handleApplyConfirmed = async () => {
    if (!yamlTarget || !diffData) return;
    setApplying(true);
    try {
      await invokeRPC('k8s/resource/apply', {
        connectionId,
        kind: yamlTarget.kind,
        namespace: yamlTarget.namespace || '',
        name: yamlTarget.name,
        manifest: diffData.parsed,
      });
      message.success(isEn ? 'Resource updated' : 'YAML 已成功应用');
      setDiffOpen(false);
      setEditing(false);
      triggerRefresh();
      await fetchYaml();
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  return (
    <>
      <Drawer
        width="min(1080px, 90vw)"
        open={Boolean(yamlTarget)}
        onClose={closeYaml}
        title={
          yamlTarget ? (
            <Space size={8}>
              <Tag color="cyan">{yamlTarget.kind}</Tag>
              <span className="mono-text">
                {yamlTarget.namespace ? `${yamlTarget.namespace}/${yamlTarget.name}` : yamlTarget.name}
              </span>
            </Space>
          ) : null
        }
        extra={
          <Space size={8}>
            <Space size={4}>
              <Switch size="small" checked={includeManaged} onChange={setIncludeManaged} disabled={editing || loading} />
              <Typography.Text style={{ fontSize: 12 }}>managedFields</Typography.Text>
            </Space>
            <Button
              size="small"
              icon={<CopyOutlined />}
              disabled={loading || !draftYaml}
              onClick={() => void copyText(draftYaml).then((ok) => ok && message.success(isEn ? 'Copied' : '已复制'))}
            >
              {isEn ? 'Copy' : '复制'}
            </Button>
            {!isSecret && !isCustomResource && (
              editing ? (
                <>
                  <Button size="small" onClick={() => { setDraftYaml(originalYaml); setEditing(false); setError(''); }}>
                    {isEn ? 'Cancel' : '取消'}
                  </Button>
                  <Button size="small" type="primary" icon={<CheckOutlined />} disabled={loading} onClick={handleReviewDiff}>
                    {isEn ? 'Preview Diff & Apply' : '预览 Diff 并应用'}
                  </Button>
                </>
              ) : (
                <Button size="small" icon={<EditOutlined />} disabled={loading} onClick={() => setEditing(true)}>
                  {isEn ? 'Edit' : '编辑'}
                </Button>
              )
            )}
            <Button size="small" icon={<ReloadOutlined spin={loading} />} onClick={() => void fetchYaml()} disabled={editing || loading} />
          </Space>
        }
      >
        <Flex vertical gap={10}>
          {masked && (
            <Alert
              type="info"
              showIcon
              message={isEn ? 'Secret values are strictly masked as <REDACTED> in YAML view.' : 'Secret 的 data/stringData 值已强制脱敏为 <REDACTED>，不可通过 YAML 覆写。'}
            />
          )}
          {error && <Alert type="error" showIcon message={error} />}
          <YamlCodeEditor
            value={draftYaml}
            readOnly={!editing}
            onChange={setDraftYaml}
            height="calc(100vh - 150px)"
            locale={locale}
            loading={loading}
          />
        </Flex>
      </Drawer>

      <Modal
        open={diffOpen}
        width={760}
        onCancel={() => setDiffOpen(false)}
        onOk={() => void handleApplyConfirmed()}
        confirmLoading={applying}
        okText={isEn ? 'Confirm Apply' : '确认应用'}
        cancelText={isEn ? 'Back' : '返回'}
        title={
          <Space size={8}>
            <span>{isEn ? 'Review YAML Changes' : '确认 YAML 变更 Diff'}</span>
            {diffData && (
              <>
                <Tag color="success">{`+${diffData.added}`}</Tag>
                <Tag color="error">{`-${diffData.removed}`}</Tag>
              </>
            )}
          </Space>
        }
      >
        <div className="k8s-terminal" style={{ maxHeight: 420 }}>
          {diffData?.lines.map((line, idx) => {
            const leadMatch = line.text.match(/^[ \t]*/);
            const leading = leadMatch ? leadMatch[0] : '';
            const segments = splitIndentSegments(leading, 2);
            const analyzed = analyzeYamlLines(line.text, 2)[0];
            return (
              <div
                key={idx}
                className="k8s-diff-line"
                style={{
                  background:
                    line.type === 'add'
                      ? 'rgba(16, 185, 129, 0.16)'
                      : line.type === 'del'
                        ? 'rgba(239, 68, 68, 0.18)'
                        : 'transparent',
                  padding: '0 6px',
                }}
              >
                <span
                  className="k8s-diff-prefix"
                  style={{
                    color:
                      line.type === 'add'
                        ? '#34d399'
                        : line.type === 'del'
                          ? '#f87171'
                          : '#71717a',
                  }}
                >
                  {line.type === 'add' ? '+ ' : line.type === 'del' ? '- ' : '  '}
                </span>
                {segments.map((seg, sIdx) => (
                  <span key={sIdx} className={`k8s-yaml-indent k8s-yaml-indent--d${sIdx % 6}`}>
                    {seg}
                  </span>
                ))}
                {analyzed
                  ? analyzed.tokens.map((tok, tIdx) =>
                      tok.type === 'plain' ? (
                        <React.Fragment key={tIdx}>{tok.text}</React.Fragment>
                      ) : (
                        <span key={tIdx} className={`k8s-yt-${tok.type}`}>
                          {tok.text}
                        </span>
                      ),
                    )
                  : line.text.slice(leading.length)}
              </div>
            );
          })}
        </div>
      </Modal>
    </>
  );
};
