import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Drawer, Flex, Select, Space, Tag, Typography } from 'antd';
import { ClearOutlined, DisconnectOutlined, ReloadOutlined } from '@ant-design/icons';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { getBridge, invokeRPC } from '../bridge/dbx';
import { useWorkbench } from '../context/WorkbenchContext';
import type { ExecPollResult, ExecSessionInfo, PodSummary } from '../types/k8s';

export const PodExecDrawer: React.FC = () => {
  const { connectionId, podExecTarget, closePodExec, locale } = useWorkbench();
  const isEn = locale === 'en';

  const [containers, setContainers] = useState<string[]>([]);
  const [container, setContainer] = useState('');
  const [shell, setShell] = useState('/bin/sh');
  const [sessionId, setSessionId] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [closedMsg, setClosedMsg] = useState('');
  const [error, setError] = useState('');

  const termElRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const sessionIdRef = useRef('');
  const lastSeqRef = useRef(0);
  sessionIdRef.current = sessionId;

  const stopSession = useCallback(async (sid?: string) => {
    const targetId = sid || sessionIdRef.current;
    if (!targetId || !connectionId) return;
    sessionIdRef.current = '';
    setSessionId('');
    try {
      await invokeRPC('k8s/exec/close', { connectionId, sessionId: targetId });
    } catch {
      // Best-effort cleanup.
    }
  }, [connectionId]);

  const startSession = useCallback(async (overrideContainer?: string, overrideShell?: string) => {
    if (!podExecTarget || !connectionId) return;
    await stopSession();
    setConnecting(true);
    setError('');
    setClosedMsg('');
    lastSeqRef.current = 0;

    const term = termRef.current;
    if (term) {
      term.clear();
      term.writeln(`\x1b[36m[Connecting to ${podExecTarget.namespace}/${podExecTarget.name}...]\x1b[0m`);
    }

    try {
      const cols = term?.cols || 100;
      const rows = term?.rows || 28;
      const info = await invokeRPC<ExecSessionInfo>('k8s/exec/start', {
        connectionId,
        namespace: podExecTarget.namespace,
        pod: podExecTarget.name,
        container: overrideContainer ?? container,
        command: [overrideShell ?? shell],
        cols,
        rows,
      });
      sessionIdRef.current = info.sessionId;
      setSessionId(info.sessionId);
      term?.focus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      term?.writeln(`\x1b[31m[Error: ${msg}]\x1b[0m`);
    } finally {
      setConnecting(false);
    }
  }, [podExecTarget, connectionId, container, shell, stopSession]);

  // Mount / dispose xterm instance when drawer opens/closes.
  useEffect(() => {
    if (!podExecTarget || !connectionId) {
      void stopSession();
      if (termRef.current) {
        termRef.current.dispose();
        termRef.current = null;
        fitRef.current = null;
      }
      return;
    }

    let disposed = false;
    let resizeObs: ResizeObserver | null = null;
    const initTimer = window.setTimeout(() => {
      if (disposed || !termElRef.current) return;
      const term = new Terminal({
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        theme: {
          background: '#141315',
          foreground: '#e4e4e7',
          cursor: '#22d3ee',
          selectionBackground: 'rgba(34, 211, 238, 0.25)',
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(termElRef.current);
      fit.fit();
      termRef.current = term;
      fitRef.current = fit;

      term.onData((data) => {
        const sid = sessionIdRef.current;
        if (!sid) return;
        void invokeRPC('k8s/exec/input', { connectionId, sessionId: sid, data }).catch(() => {});
      });

      resizeObs = new ResizeObserver(() => {
        try {
          fit.fit();
          const sid = sessionIdRef.current;
          if (sid) {
            void invokeRPC('k8s/exec/resize', { connectionId, sessionId: sid, cols: term.cols, rows: term.rows }).catch(() => {});
          }
        } catch {
          // Ignore transient resize errors.
        }
      });
      resizeObs.observe(termElRef.current);

      void invokeRPC<{ summary: PodSummary }>('k8s/pods/get', {
        connectionId,
        namespace: podExecTarget.namespace,
        name: podExecTarget.name,
      })
        .then((res) => {
          if (disposed) return;
          const all = res.summary?.containers || [];
          setContainers(all.map((c) => c.name));
          const initial = podExecTarget.container || all.find((c) => !c.init)?.name || all[0]?.name || '';
          setContainer(initial);
          void startSession(initial, shell);
        })
        .catch(() => {
          if (!disposed) void startSession(podExecTarget.container || '', shell);
        });
    }, 60);

    return () => {
      disposed = true;
      window.clearTimeout(initTimer);
      resizeObs?.disconnect();
      void stopSession();
      if (termRef.current) {
        termRef.current.dispose();
        termRef.current = null;
        fitRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [podExecTarget, connectionId]);

  // Dual delivery: real-time onEvent push + cursor-deduplicated polling fallback.
  useEffect(() => {
    if (!sessionId || !connectionId) return;

    const handleChunk = (seq: number, data: string, closed?: boolean, errMsg?: string) => {
      if (seq <= lastSeqRef.current) return;
      lastSeqRef.current = seq;
      if (data) termRef.current?.write(data);
      if (closed) {
        setClosedMsg(errMsg || (isEn ? 'Session closed.' : '终端会话已断开。'));
        termRef.current?.writeln(`\r\n\x1b[33m[${errMsg || 'Session closed'}]\x1b[0m`);
        sessionIdRef.current = '';
        setSessionId('');
      }
    };

    const bridge = getBridge();
    const unsub = bridge?.onEvent?.((ev: unknown) => {
      const rec = ev as { method?: string; params?: Record<string, unknown> } | undefined;
      if (rec?.method === 'k8s/exec/output' && rec.params?.sessionId === sessionId) {
        handleChunk(
          Number(rec.params.seq || 0),
          String(rec.params.data || ''),
          Boolean(rec.params.closed),
          rec.params.error ? String(rec.params.error) : undefined,
        );
      }
    });

    const timer = window.setInterval(() => {
      const sid = sessionIdRef.current;
      if (!sid) return;
      void invokeRPC<ExecPollResult>('k8s/exec/poll', {
        connectionId,
        sessionId: sid,
        afterSeq: lastSeqRef.current,
      })
        .then((res) => {
          for (const ch of res.chunks || []) {
            handleChunk(ch.seq, ch.data);
          }
          if (res.closed) {
            handleChunk(Math.max(res.lastSeq, lastSeqRef.current + 1), '', true, res.error);
          }
        })
        .catch(() => {});
    }, 250);

    return () => {
      unsub?.();
      window.clearInterval(timer);
    };
  }, [sessionId, connectionId, isEn]);

  return (
    <Drawer
      width={920}
      open={Boolean(podExecTarget)}
      onClose={closePodExec}
      destroyOnClose
      title={
        podExecTarget ? (
          <Space size={8}>
            <span>{isEn ? 'Pod Terminal' : 'Pod 交互终端'}</span>
            <Tag color="cyan" className="mono-text">{`${podExecTarget.namespace}/${podExecTarget.name}`}</Tag>
            <Tag color={sessionId ? 'success' : 'default'}>
              {sessionId ? (isEn ? 'Connected' : '已连接') : (isEn ? 'Disconnected' : '未连接')}
            </Tag>
          </Space>
        ) : null
      }
      extra={
        <Space size={6}>
          <Select
            size="small"
            style={{ width: 140 }}
            value={container || undefined}
            placeholder={isEn ? 'Container' : '容器'}
            onChange={(c) => {
              setContainer(c);
              void startSession(c, shell);
            }}
            options={containers.map((c) => ({ value: c, label: c }))}
          />
          <Select
            size="small"
            style={{ width: 110 }}
            value={shell}
            onChange={(sh) => {
              setShell(sh);
              void startSession(container, sh);
            }}
            options={[
              { value: '/bin/sh', label: '/bin/sh' },
              { value: '/bin/bash', label: '/bin/bash' },
              { value: 'ash', label: 'ash' },
            ]}
          />
          <Button size="small" icon={<ClearOutlined />} onClick={() => termRef.current?.clear()} />
          <Button size="small" icon={<ReloadOutlined spin={connecting} />} onClick={() => void startSession()}>
            {isEn ? 'Reconnect' : '重连'}
          </Button>
          {sessionId && (
            <Button size="small" danger icon={<DisconnectOutlined />} onClick={() => void stopSession()}>
              {isEn ? 'Close' : '断开'}
            </Button>
          )}
        </Space>
      }
    >
      <Flex vertical gap={10} style={{ height: '100%' }}>
        {error && <Alert type="error" showIcon message={error} />}
        {closedMsg && !error && <Alert type="info" showIcon message={closedMsg} />}
        <div
          ref={termElRef}
          style={{
            flex: 1,
            minHeight: 420,
            background: '#141315',
            borderRadius: 10,
            padding: 8,
            border: '1px solid var(--k8s-terminal-border)',
            overflow: 'hidden',
          }}
        />
        <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
          {isEn
            ? 'Uses Kubernetes WebSocket exec (v4.channel.k8s.io). Interactive sessions close automatically when closing this drawer or disconnecting.'
            : '通过 Kubernetes WebSocket exec（v4.channel.k8s.io）通信；关闭抽屉或断开集群连接时将自动释放会话。'}
        </Typography.Text>
      </Flex>
    </Drawer>
  );
};
