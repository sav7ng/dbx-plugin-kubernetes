import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Drawer,
  Flex,
  Input,
  Select,
  Space,
  Spin,
  Switch,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  CopyOutlined,
  DownloadOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { copyText, invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { PodLogResult, PodSummary } from '../types/k8s';

export const PodLogDrawer: React.FC = () => {
  const { connectionId, podLogTarget, closePodLogs, locale } = useWorkbench();
  const isEn = locale === 'en';

  const [containers, setContainers] = useState<string[]>([]);
  const [container, setContainer] = useState<string>('');
  const [previous, setPrevious] = useState(false);
  const [timestamps, setTimestamps] = useState(true);
  const [tailLines, setTailLines] = useState(200);
  const [autoFollow, setAutoFollow] = useState(true);
  const [wrap, setWrap] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [log, setLog] = useState<PodLogResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const termRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!podLogTarget || !connectionId) {
      setContainers([]);
      setLog(null);
      setError('');
      return;
    }
    setContainer(podLogTarget.container || '');
    setPrevious(false);
    setKeyword('');
    void invokeRPC<{ summary: PodSummary }>('k8s/pods/get', {
      connectionId,
      namespace: podLogTarget.namespace,
      name: podLogTarget.name,
    })
      .then((res) => {
        const names = (res.summary?.containers || []).map((c) => c.name);
        setContainers(names);
        if (!podLogTarget.container && names.length > 0) {
          const firstNonInit = (res.summary?.containers || []).find((c) => !c.init);
          setContainer(firstNonInit?.name || names[0]);
        }
      })
      .catch(() => {
        // Proceed with default container log call.
      });
  }, [podLogTarget, connectionId]);

  const fetchLogs = useCallback(async () => {
    if (!podLogTarget || !connectionId) return;
    setLoading(true);
    setError('');
    try {
      const res = await invokeRPC<PodLogResult>('k8s/pods/logs', {
        connectionId,
        namespace: podLogTarget.namespace,
        name: podLogTarget.name,
        container,
        previous,
        tailLines,
        timestamps,
      });
      setLog(res);
      if (autoFollow && termRef.current) {
        window.setTimeout(() => {
          if (termRef.current) termRef.current.scrollTop = termRef.current.scrollHeight;
        }, 40);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [podLogTarget, connectionId, container, previous, tailLines, timestamps, autoFollow]);

  useEffect(() => {
    if (!podLogTarget) return;
    void fetchLogs();
  }, [podLogTarget, container, previous, tailLines, timestamps, fetchLogs]);

  useEffect(() => {
    if (!podLogTarget || !autoFollow || previous) return;
    const id = window.setInterval(() => {
      void fetchLogs();
    }, 5000);
    return () => window.clearInterval(id);
  }, [podLogTarget, autoFollow, previous, fetchLogs]);

  const filteredText = useMemo(() => {
    const raw = log?.content || '';
    if (!keyword.trim()) return raw;
    const kw = keyword.trim().toLowerCase();
    return raw
      .split('\n')
      .filter((l) => l.toLowerCase().includes(kw))
      .join('\n');
  }, [log?.content, keyword]);

  const handleDownload = () => {
    if (!podLogTarget || !filteredText) return;
    const blob = new Blob([filteredText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${podLogTarget.namespace}-${podLogTarget.name}${container ? `-${container}` : ''}.log`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Drawer
      width="min(1160px, 92vw)"
      open={Boolean(podLogTarget)}
      onClose={closePodLogs}
      styles={{ header: { gap: 12 } }}
      title={
        podLogTarget ? (
          <Flex align="center" gap={8} style={{ minWidth: 0 }}>
            <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
              {isEn ? 'Pod Logs' : 'Pod 实时日志'}
            </span>
            <Tooltip title={`${podLogTarget.namespace}/${podLogTarget.name}`}>
              <Typography.Text
                type="secondary"
                className="mono-text"
                style={{
                  fontSize: 12,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {`${podLogTarget.namespace}/${podLogTarget.name}`}
              </Typography.Text>
            </Tooltip>
          </Flex>
        ) : null
      }
      extra={
        <Space size={8} style={{ flexShrink: 0 }}>
          <Button size="small" icon={<CopyOutlined />} onClick={() => void copyText(filteredText).then((ok) => ok && message.success(isEn ? 'Copied' : '已复制'))}>
            {isEn ? 'Copy' : '复制'}
          </Button>
          <Button size="small" icon={<DownloadOutlined />} onClick={handleDownload}>
            .log
          </Button>
          <Button size="small" icon={<ReloadOutlined spin={loading} />} onClick={() => void fetchLogs()}>
            {isEn ? 'Refresh' : '刷新'}
          </Button>
        </Space>
      }
    >
      <Flex vertical gap={12}>
        <Flex wrap align="center" gap={10}>
          <Select
            size="small"
            style={{ width: 170 }}
            value={container || undefined}
            placeholder={isEn ? 'Default container' : '默认容器'}
            onChange={setContainer}
            options={containers.map((c) => ({ value: c, label: c }))}
          />
          <Select
            size="small"
            style={{ width: 110 }}
            value={tailLines}
            onChange={setTailLines}
            options={[100, 200, 500, 1000, 2000].map((n) => ({ value: n, label: `Tail ${n}` }))}
          />
          <Space size={4}>
            <Switch size="small" checked={previous} onChange={setPrevious} />
            <Typography.Text style={{ fontSize: 12 }}>{isEn ? 'Previous' : '前序容器'}</Typography.Text>
          </Space>
          <Space size={4}>
            <Switch size="small" checked={timestamps} onChange={setTimestamps} />
            <Typography.Text style={{ fontSize: 12 }}>{isEn ? 'Timestamps' : '时间戳'}</Typography.Text>
          </Space>
          <Space size={4}>
            <Switch size="small" checked={autoFollow} onChange={setAutoFollow} disabled={previous} />
            <Typography.Text style={{ fontSize: 12 }}>{isEn ? 'Auto (5s)' : '自动刷新(5s)'}</Typography.Text>
          </Space>
          <Space size={4}>
            <Switch size="small" checked={wrap} onChange={setWrap} />
            <Typography.Text style={{ fontSize: 12 }}>{isEn ? 'Wrap' : '换行'}</Typography.Text>
          </Space>
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined />}
            placeholder={isEn ? 'Filter log lines...' : '过滤日志关键字...'}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 200, marginLeft: 'auto' }}
          />
        </Flex>

        {log?.truncated && (
          <Alert
            type="warning"
            showIcon
            message={isEn ? 'Output truncated at 512KB (secrets redacted automatically)' : '日志已按 512KB 上限截断，敏感凭据已自动脱敏'}
          />
        )}
        {error && <Alert type="error" showIcon message={error} />}

        <Spin spinning={loading} tip={isEn ? 'Loading logs...' : '正在读取日志...'}>
          <div ref={termRef} className={`k8s-terminal ${wrap ? 'k8s-terminal--wrap' : ''}`}>
            {filteredText || (loading ? (isEn ? 'Loading logs...' : '正在读取日志...') : (isEn ? '(empty log output)' : '（暂无日志输出）'))}
          </div>
        </Spin>
      </Flex>
    </Drawer>
  );
};
