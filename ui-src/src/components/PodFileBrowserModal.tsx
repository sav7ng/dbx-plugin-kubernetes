import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Breadcrumb,
  Button,
  Checkbox,
  Flex,
  Input,
  Modal,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DownloadOutlined,
  EditOutlined,
  EnterOutlined,
  EyeOutlined,
  FileAddOutlined,
  FileOutlined,
  FolderAddOutlined,
  FolderOpenFilled,
  FolderOutlined,
  HomeFilled,
  LinkOutlined,
  LoadingOutlined,
  ReloadOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { PodFileEntry, PodFileListResult, PodFileReadResult } from '../types/k8s';
import { formatBytes } from '../utils/format';
import { compareNumber, compareText } from '../utils/tableSort';
import { YamlCodeEditor } from './YamlCodeEditor';

const MAX_FILE_BYTES = 2 * 1024 * 1024;

function joinPosix(dir: string, name: string): string {
  if (dir === '/') return `/${name}`;
  return `${dir.replace(/\/+$/, '')}/${name}`;
}

function triggerDownloadBase64(filename: string, base64: string): void {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function encodeTextToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

interface TreeDirNode {
  path: string;
  name: string;
  children?: TreeDirNode[];
  expanded: boolean;
}

export const PodFileBrowserModal: React.FC = () => {
  const { connectionId, podFileBrowserTarget, closePodFileBrowser, locale } = useWorkbench();
  const isEn = locale === 'en';
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [currentPath, setCurrentPath] = useState('/');
  const [user, setUser] = useState('');
  const [entries, setEntries] = useState<PodFileEntry[]>([]);
  const [showHidden, setShowHidden] = useState(false);
  const [filterText, setFilterText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [treeDirs, setTreeDirs] = useState<Record<string, PodFileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set(['/']));

  // Modals
  const [createMode, setCreateMode] = useState<'file' | 'folder' | null>(null);
  const [createName, setCreateName] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  const [renameTarget, setRenameTarget] = useState<PodFileEntry | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);

  const [previewData, setPreviewData] = useState<PodFileReadResult | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewPath, setPreviewPath] = useState('');
  const [previewName, setPreviewName] = useState('');
  const [previewDraft, setPreviewDraft] = useState('');
  const [previewSaving, setPreviewSaving] = useState(false);
  const [downloadingPath, setDownloadingPath] = useState('');
  const [uploading, setUploading] = useState(false);

  const loadDir = useCallback(async (dirPath: string, hidden = showHidden) => {
    if (!connectionId || !podFileBrowserTarget) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<PodFileListResult>('k8s/pods/files/list', {
        connectionId,
        namespace: podFileBrowserTarget.namespace,
        pod: podFileBrowserTarget.pod,
        container: podFileBrowserTarget.container || '',
        path: dirPath,
        showHidden: hidden,
      });
      const list = res.entries || [];
      setCurrentPath(res.path || dirPath);
      setUser(res.user || '');
      setEntries(list);
      setTreeDirs((prev) => ({ ...prev, [res.path || dirPath]: list.filter((e) => e.isDir) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [connectionId, podFileBrowserTarget, showHidden]);

  useEffect(() => {
    if (podFileBrowserTarget) {
      setCurrentPath('/');
      setFilterText('');
      setTreeDirs({});
      setExpandedDirs(new Set(['/']));
      void loadDir('/', showHidden);
    } else {
      setEntries([]);
      setError('');
      setPreviewOpen(false);
      setPreviewData(null);
    }
  }, [podFileBrowserTarget]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) => e.name.toLowerCase().includes(q));
  }, [entries, filterText]);

  const pathSegments = useMemo(() => {
    if (currentPath === '/') return [];
    return currentPath.split('/').filter(Boolean);
  }, [currentPath]);

  const handleToggleHidden = (checked: boolean) => {
    setShowHidden(checked);
    void loadDir(currentPath, checked);
  };

  const handleNavigate = (dirPath: string) => {
    setFilterText('');
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      next.add(dirPath);
      return next;
    });
    void loadDir(dirPath, showHidden);
  };

  const handleDownload = async (entry: PodFileEntry) => {
    if (!connectionId || !podFileBrowserTarget) return;
    setDownloadingPath(entry.path);
    try {
      const res = await invokeRPC<PodFileReadResult>('k8s/pods/files/read', {
        connectionId,
        namespace: podFileBrowserTarget.namespace,
        pod: podFileBrowserTarget.pod,
        container: podFileBrowserTarget.container || '',
        path: entry.path,
        maxBytes: MAX_FILE_BYTES,
      });
      triggerDownloadBase64(entry.name, res.contentBase64);
      if (res.truncated) {
        message.warning(isEn ? 'File exceeded 2 MiB and was truncated.' : '文件超过 2 MiB，已按上限截断下载。');
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingPath('');
    }
  };

  const handlePreview = async (entry: PodFileEntry) => {
    if (!connectionId || !podFileBrowserTarget) return;
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewPath(entry.path);
    setPreviewName(entry.name);
    setPreviewData(null);
    try {
      const res = await invokeRPC<PodFileReadResult>('k8s/pods/files/read', {
        connectionId,
        namespace: podFileBrowserTarget.namespace,
        pod: podFileBrowserTarget.pod,
        container: podFileBrowserTarget.container || '',
        path: entry.path,
        maxBytes: MAX_FILE_BYTES,
      });
      setPreviewData(res);
      setPreviewDraft(res.textPreview || '');
    } catch (err) {
      setPreviewOpen(false);
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSavePreview = async () => {
    if (!connectionId || !podFileBrowserTarget || !previewData) return;
    setPreviewSaving(true);
    try {
      await invokeRPC('k8s/pods/files/write', {
        connectionId,
        namespace: podFileBrowserTarget.namespace,
        pod: podFileBrowserTarget.pod,
        container: podFileBrowserTarget.container || '',
        path: previewData.path,
        contentBase64: encodeTextToBase64(previewDraft),
      });
      message.success(isEn ? 'Saved file' : '文件已保存');
      setPreviewOpen(false);
      setPreviewData(null);
      void loadDir(currentPath, showHidden);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewSaving(false);
    }
  };

  const handleCreateSubmit = async () => {
    const trimmed = createName.trim();
    if (!trimmed || trimmed.includes('/') || !connectionId || !podFileBrowserTarget || !createMode) return;
    const targetPath = joinPosix(currentPath, trimmed);
    setCreateBusy(true);
    try {
      if (createMode === 'folder') {
        await invokeRPC('k8s/pods/files/mkdir', {
          connectionId,
          namespace: podFileBrowserTarget.namespace,
          pod: podFileBrowserTarget.pod,
          container: podFileBrowserTarget.container || '',
          path: targetPath,
        });
        message.success(isEn ? `Created folder ${trimmed}` : `已创建文件夹：${trimmed}`);
      } else {
        await invokeRPC('k8s/pods/files/write', {
          connectionId,
          namespace: podFileBrowserTarget.namespace,
          pod: podFileBrowserTarget.pod,
          container: podFileBrowserTarget.container || '',
          path: targetPath,
          contentBase64: '',
        });
        message.success(isEn ? `Created file ${trimmed}` : `已创建文件：${trimmed}`);
      }
      setCreateMode(null);
      setCreateName('');
      void loadDir(currentPath, showHidden);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setCreateBusy(false);
    }
  };

  const handleRenameSubmit = async () => {
    const trimmed = renameVal.trim();
    if (!renameTarget || !trimmed || trimmed.includes('/') || !connectionId || !podFileBrowserTarget) return;
    const parent = renameTarget.path.slice(0, renameTarget.path.lastIndexOf('/')) || '/';
    const newPath = joinPosix(parent, trimmed);
    setRenameBusy(true);
    try {
      await invokeRPC('k8s/pods/files/rename', {
        connectionId,
        namespace: podFileBrowserTarget.namespace,
        pod: podFileBrowserTarget.pod,
        container: podFileBrowserTarget.container || '',
        oldPath: renameTarget.path,
        newPath,
      });
      message.success(isEn ? `Renamed to ${trimmed}` : `已重命名为：${trimmed}`);
      setRenameTarget(null);
      void loadDir(currentPath, showHidden);
    } catch (err) {
      message.error(err instanceof Error ? err.message : String(err));
    } finally {
      setRenameBusy(false);
    }
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !connectionId || !podFileBrowserTarget) return;
    if (file.size > MAX_FILE_BYTES) {
      message.error(isEn ? 'Upload limit is 2 MiB.' : '单文件上传上限为 2 MiB。');
      return;
    }
    setUploading(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const result = String(reader.result || '');
        const comma = result.indexOf(',');
        const b64 = comma >= 0 ? result.slice(comma + 1) : '';
        await invokeRPC('k8s/pods/files/write', {
          connectionId,
          namespace: podFileBrowserTarget.namespace,
          pod: podFileBrowserTarget.pod,
          container: podFileBrowserTarget.container || '',
          path: joinPosix(currentPath, file.name),
          contentBase64: b64,
        });
        message.success(isEn ? `Uploaded ${file.name}` : `已上传：${file.name}`);
        void loadDir(currentPath, showHidden);
      } catch (err) {
        message.error(err instanceof Error ? err.message : String(err));
      } finally {
        setUploading(false);
      }
    };
    reader.onerror = () => {
      setUploading(false);
      message.error(isEn ? 'Failed to read local file' : '读取本地文件失败');
    };
    reader.readAsDataURL(file);
  };

  const renderTreeNodes = (dirPath: string, depth: number): React.ReactNode => {
    const children = treeDirs[dirPath] || [];
    return children.map((dir) => {
      const isExpanded = expandedDirs.has(dir.path);
      const isActive = currentPath === dir.path;
      const node: TreeDirNode = { path: dir.path, name: dir.name, expanded: isExpanded };
      return (
        <React.Fragment key={node.path}>
          <button
            type="button"
            className={`k8s-fb-tree-item ${isActive ? 'k8s-fb-tree-item--active' : ''}`}
            style={{ paddingLeft: 10 + depth * 14 }}
            onClick={() => handleNavigate(node.path)}
          >
            {isActive || isExpanded ? (
              <FolderOpenFilled style={{ color: '#0891b2', flexShrink: 0 }} />
            ) : (
              <FolderOutlined style={{ color: 'var(--k8s-text-tertiary)', flexShrink: 0 }} />
            )}
            <span className="k8s-fb-tree-label">{node.name}</span>
          </button>
          {isExpanded && renderTreeNodes(node.path, depth + 1)}
        </React.Fragment>
      );
    });
  };

  return (
    <>
      <Modal
        open={Boolean(podFileBrowserTarget)}
        onCancel={closePodFileBrowser}
        width={1060}
        centered
        footer={[
          <Button key="close" onClick={closePodFileBrowser}>
            {isEn ? 'Close' : '关闭'}
          </Button>,
        ]}
        className="k8s-fb-modal"
        title={
          podFileBrowserTarget ? (
            <Flex align="center" justify="space-between" gap={12} style={{ paddingRight: 28 }}>
              <span className="mono-text" style={{ fontSize: 13.5 }}>
                {`${isEn ? 'File Browser' : '文件浏览器'}: ${podFileBrowserTarget.namespace}/${podFileBrowserTarget.pod}${podFileBrowserTarget.container ? `/${podFileBrowserTarget.container}` : ''}`}
              </span>
              {user && (
                <Space size={6}>
                  <Typography.Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>
                    {isEn ? 'User' : '容器内用户身份'}:
                  </Typography.Text>
                  <Tag color="cyan" className="mono-text" style={{ margin: 0 }}>{user}</Tag>
                </Space>
              )}
            </Flex>
          ) : null
        }
      >
        <div className="k8s-fb-layout">
          {/* Left Directory Tree */}
          <div className="k8s-fb-tree">
            <button
              type="button"
              className={`k8s-fb-tree-item ${currentPath === '/' ? 'k8s-fb-tree-item--active' : ''}`}
              onClick={() => handleNavigate('/')}
            >
              <HomeFilled style={{ color: '#0891b2', flexShrink: 0 }} />
              <span className="k8s-fb-tree-label">/</span>
            </button>
            {renderTreeNodes('/', 1)}
            {loading && Object.keys(treeDirs).length === 0 && (
              <div style={{ padding: '12px 0', textAlign: 'center' }}><Spin size="small" /></div>
            )}
          </div>

          {/* Right Pane */}
          <div className="k8s-fb-main">
            <Flex align="center" justify="space-between" wrap gap={8}>
              <Breadcrumb
                items={[
                  {
                    title: (
                      <a onClick={() => handleNavigate('/')}>
                        <HomeFilled />
                      </a>
                    ),
                  },
                  ...pathSegments.map((seg, idx) => {
                    const segPath = '/' + pathSegments.slice(0, idx + 1).join('/');
                    return {
                      title: <a className="mono-text" onClick={() => handleNavigate(segPath)}>{seg}</a>,
                    };
                  }),
                ]}
              />
              <Button size="small" icon={<ReloadOutlined spin={loading} />} onClick={() => void loadDir(currentPath, showHidden)}>
                {isEn ? 'Refresh' : '刷新'}
              </Button>
            </Flex>

            <Flex align="center" justify="space-between" wrap gap={8}>
              <Space size={10} wrap>
                <Input
                  size="small"
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder={isEn ? 'Filter in current folder' : '当前文件夹内按名称过滤'}
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  style={{ width: 220 }}
                />
                <Checkbox checked={showHidden} onChange={(e) => handleToggleHidden(e.target.checked)}>
                  <span style={{ fontSize: 12 }}>Show Hidden</span>
                </Checkbox>
              </Space>
              <Space size={6} wrap>
                <Button size="small" icon={<FileAddOutlined />} onClick={() => { setCreateName(''); setCreateMode('file'); }}>
                  {isEn ? 'New File' : '创建文件'}
                </Button>
                <Button size="small" icon={<FolderAddOutlined />} onClick={() => { setCreateName(''); setCreateMode('folder'); }}>
                  {isEn ? 'New Folder' : '创建文件夹'}
                </Button>
                <input
                  ref={uploadInputRef}
                  type="file"
                  style={{ display: 'none' }}
                  onChange={handleUploadFile}
                />
                <Button
                  size="small"
                  type="primary"
                  icon={<UploadOutlined />}
                  loading={uploading}
                  onClick={() => uploadInputRef.current?.click()}
                >
                  {isEn ? 'Upload' : '上传'}
                </Button>
              </Space>
            </Flex>

            {error && <Alert type="error" showIcon message={error} />}

            <Table<PodFileEntry>
              size="small"
              rowKey="path"
              loading={loading}
              dataSource={filteredEntries}
              scroll={{ x: 740, y: 380 }}
              pagination={false}
              columns={[
                {
                  title: isEn ? 'Name' : '文件名',
                  dataIndex: 'name',
                  width: 240,
                  ellipsis: true,
                  sorter: (a, b) => Number(b.isDir) - Number(a.isDir) || compareText(a.name, b.name),
                  render: (v: string, r) => (
                    <Space size={6}>
                      {r.isDir ? (
                        <FolderOutlined style={{ color: '#0891b2' }} />
                      ) : r.isSymlink ? (
                        <LinkOutlined style={{ color: '#10b981' }} />
                      ) : (
                        <FileOutlined style={{ color: 'var(--k8s-text-tertiary)' }} />
                      )}
                      {r.isDir ? (
                        <a className="mono-text" onClick={() => handleNavigate(r.path)}>{v}</a>
                      ) : (
                        <span className="mono-text">
                          {v}
                          {r.isSymlink && r.linkTarget ? (
                            <span style={{ color: '#10b981', marginLeft: 4 }}>{`-> ${r.linkTarget}`}</span>
                          ) : null}
                        </span>
                      )}
                    </Space>
                  ),
                },
                {
                  title: isEn ? 'Mode' : '属性',
                  dataIndex: 'mode',
                  width: 110,
                  sorter: (a, b) => compareText(a.mode, b.mode),
                  render: (v: string) => <span className="mono-text" style={{ fontSize: 11.5 }}>{v}</span>,
                },
                {
                  title: 'Owner',
                  dataIndex: 'owner',
                  width: 75,
                  sorter: (a, b) => compareText(a.owner, b.owner),
                },
                {
                  title: 'Group',
                  dataIndex: 'group',
                  width: 75,
                  sorter: (a, b) => compareText(a.group, b.group),
                },
                {
                  title: isEn ? 'Size' : '文件大小',
                  dataIndex: 'size',
                  width: 90,
                  sorter: (a, b) => compareNumber(a.size, b.size),
                  render: (v: number) => <span className="tabular-nums">{formatBytes(v)}</span>,
                },
                {
                  title: isEn ? 'Modified' : '更新时间',
                  dataIndex: 'modTime',
                  width: 150,
                  ellipsis: true,
                  sorter: (a, b) => compareText(a.modTime, b.modTime),
                  render: (v: string) => <span className="mono-text" style={{ fontSize: 11.5 }}>{v}</span>,
                },
                {
                  title: isEn ? 'Operation' : '操作',
                  width: 180,
                  render: (_, r) => (
                    <Space size={4}>
                      <button
                        type="button"
                        className="k8s-action-btn"
                        onClick={() => {
                          setRenameTarget(r);
                          setRenameVal(r.name);
                        }}
                      >
                        <EditOutlined />
                        <span>{isEn ? 'Rename' : '重命名'}</span>
                      </button>
                      {r.isDir ? (
                        <button type="button" className="k8s-action-btn k8s-action-btn--primary" onClick={() => handleNavigate(r.path)}>
                          <EnterOutlined />
                          <span>{isEn ? 'Open' : '进入'}</span>
                        </button>
                      ) : (
                        <>
                          <button type="button" className="k8s-action-btn" onClick={() => void handlePreview(r)} title={isEn ? 'Preview/Edit' : '预览/编辑'}>
                            <EyeOutlined />
                          </button>
                          <button
                            type="button"
                            className="k8s-action-btn k8s-action-btn--primary"
                            disabled={downloadingPath === r.path}
                            onClick={() => void handleDownload(r)}
                            title={isEn ? 'Download' : '下载'}
                          >
                            {downloadingPath === r.path ? <LoadingOutlined /> : <DownloadOutlined />}
                          </button>
                        </>
                      )}
                    </Space>
                  ),
                },
              ]}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(createMode)}
        title={createMode === 'folder' ? (isEn ? 'Create Folder' : '创建文件夹') : (isEn ? 'Create File' : '创建文件')}
        onCancel={() => setCreateMode(null)}
        confirmLoading={createBusy}
        onOk={() => void handleCreateSubmit()}
      >
        <Input
          autoFocus
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          placeholder={createMode === 'folder' ? 'my-folder' : 'config.conf'}
          onPressEnter={() => void handleCreateSubmit()}
        />
      </Modal>

      <Modal
        open={Boolean(renameTarget)}
        title={isEn ? 'Rename' : '重命名'}
        onCancel={() => setRenameTarget(null)}
        confirmLoading={renameBusy}
        onOk={() => void handleRenameSubmit()}
      >
        <Input
          autoFocus
          value={renameVal}
          onChange={(e) => setRenameVal(e.target.value)}
          onPressEnter={() => void handleRenameSubmit()}
        />
      </Modal>

      <Modal
        open={previewOpen}
        onCancel={() => { setPreviewOpen(false); setPreviewData(null); }}
        width={820}
        title={<span className="mono-text">{previewData?.path || previewPath}</span>}
        footer={[
          <Button key="dl" disabled={!previewData} icon={<DownloadOutlined />} onClick={() => previewData && triggerDownloadBase64(previewName, previewData.contentBase64)}>
            {isEn ? 'Download' : '下载'}
          </Button>,
          <Button key="cancel" onClick={() => { setPreviewOpen(false); setPreviewData(null); }}>
            {isEn ? 'Close' : '关闭'}
          </Button>,
          ...(previewData && !previewData.isBinary && !previewData.truncated
            ? [
                <Button key="save" type="primary" loading={previewSaving} onClick={() => void handleSavePreview()}>
                  {isEn ? 'Save' : '保存修改'}
                </Button>,
              ]
            : []),
        ]}
      >
        {previewLoading ? (
          <div style={{ textAlign: 'center', padding: '56px 0' }}><Spin /></div>
        ) : previewData?.isBinary ? (
          <Alert
            type="info"
            showIcon
            message={isEn ? 'Binary file cannot be previewed as text. Click Download to save locally.' : '检测到二进制文件，请点击「下载」保存到本地查看。'}
          />
        ) : (
          <Flex vertical gap={8}>
            {previewData?.truncated && (
              <Alert
                type="warning"
                showIcon
                message={isEn ? 'File truncated at 2 MiB; saving is disabled.' : '文件超过 2 MiB 已截断展示，已禁用保存。'}
              />
            )}
            {/\.(ya?ml)$/i.test(previewName) ? (
              <YamlCodeEditor
                value={previewDraft}
                readOnly={Boolean(previewData?.truncated)}
                onChange={setPreviewDraft}
                height={440}
                locale={locale}
              />
            ) : (
              <Input.TextArea
                className="k8s-yaml-editor"
                value={previewDraft}
                readOnly={Boolean(previewData?.truncated)}
                onChange={(e) => setPreviewDraft(e.target.value)}
                autoSize={{ minRows: 12, maxRows: 24 }}
              />
            )}
          </Flex>
        )}
      </Modal>
    </>
  );
};
