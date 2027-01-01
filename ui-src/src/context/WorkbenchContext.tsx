import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  hasExplicitHostTheme,
  invokeRPC,
  listOwnedConnections,
  readHostAppearance,
  reopenOwnedConnection,
  setWorkbenchTitle,
  storageGet,
  storageSet,
  waitForHost,
  type OwnedConnectionSummary,
} from '../bridge/dbx';
import { getMessages, normalizeLocale, type LocaleKey, type Messages } from '../i18n/messages';
import type { ClusterStatus, NamespaceSummary } from '../types/k8s';
import { LAST_CONNECTION_STORAGE_KEY, resolveInitialConnection } from '../utils/connectionSelection';
import {
  CLUSTER_META_STORAGE_KEY,
  mergeClusterMeta,
  normalizeClusterMetaMap,
  type ClusterCardMeta,
} from '../utils/clusterMetaCache';
import {
  isItemPinned,
  normalizePinnedItems,
  PINNED_STORAGE_KEY,
  removePinnedItem,
  togglePinnedItem,
  type PinnedItem,
  type PinnedItemKind,
} from '../utils/pinnedItems';

export type ThemeMode = 'auto' | 'light' | 'dark';

export interface PodLogTarget {
  namespace: string;
  name: string;
  container?: string;
}

export interface PodExecTarget {
  namespace: string;
  name: string;
  container?: string;
}

export interface PodFileBrowserTarget {
  namespace: string;
  pod: string;
  container?: string;
}

export interface PortForwardTarget {
  namespace: string;
  pod?: string;
  serviceName?: string;
  defaultPort?: number;
}

export interface WorkloadTarget {
  kind: 'Deployment' | 'StatefulSet' | 'DaemonSet' | 'Job' | 'CronJob';
  namespace: string;
  name: string;
}

export interface PodDetailTarget {
  namespace: string;
  name: string;
}

export interface YamlTarget {
  kind: string;
  namespace?: string;
  name: string;
  editable?: boolean;
  group?: string;
  version?: string;
  plural?: string;
}

const NAMESPACE_STORAGE_KEY = 'selected-namespace';

interface WorkbenchContextValue {
  ready: boolean;
  connectionId: string;
  connectionName: string;
  availableConnections: OwnedConnectionSummary[];
  connectionsLoading: boolean;
  connectingConnectionId: string;
  connectError: string;
  refreshConnections: () => Promise<OwnedConnectionSummary[]>;
  selectConnection: (targetId: string, opts?: { name?: string; forceReconnect?: boolean }) => Promise<void>;
  locale: LocaleKey;
  t: Messages;
  isDark: boolean;
  hostAppearance: 'light' | 'dark';
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  themeTokens: Record<string, string>;
  refreshTick: number;
  triggerRefresh: () => void;
  status: ClusterStatus | null;
  metaLoading: boolean;
  clusterMetaMap: Record<string, ClusterCardMeta>;
  namespaces: NamespaceSummary[];
  namespacesLoading: boolean;
  namespace: string;
  setNamespace: (ns: string) => void;
  reloadMeta: () => Promise<void>;
  reconnect: () => Promise<void>;
  switcherOpen: boolean;
  openSwitcher: () => void;
  closeSwitcher: () => void;
  // Shared drawers
  podLogTarget: PodLogTarget | null;
  openPodLogs: (target: PodLogTarget) => void;
  closePodLogs: () => void;
  podExecTarget: PodExecTarget | null;
  openPodExec: (target: PodExecTarget) => void;
  closePodExec: () => void;
  podFileBrowserTarget: PodFileBrowserTarget | null;
  openPodFileBrowser: (target: PodFileBrowserTarget) => void;
  closePodFileBrowser: () => void;
  portForwardTarget: PortForwardTarget | null;
  openPortForward: (target: PortForwardTarget) => void;
  closePortForward: () => void;
  workloadTarget: WorkloadTarget | null;
  openWorkloadDetail: (target: WorkloadTarget) => void;
  closeWorkloadDetail: () => void;
  podDetailTarget: PodDetailTarget | null;
  openPodDetail: (target: PodDetailTarget) => void;
  closePodDetail: () => void;
  nodeDetailTarget: string | null;
  openNodeDetail: (nodeName: string) => void;
  closeNodeDetail: () => void;
  yamlTarget: YamlTarget | null;
  openYaml: (target: YamlTarget) => void;
  closeYaml: () => void;
  createResourceOpen: boolean;
  openCreateResource: () => void;
  closeCreateResource: () => void;
  // Pinned items
  pinnedItems: PinnedItem[];
  isPinned: (kind: PinnedItemKind, key: string) => boolean;
  togglePin: (item: PinnedItem) => boolean;
  unpinItem: (kind: PinnedItemKind, key: string) => void;
  // Storage helpers scoped by connection
  remember: (key: string, value: unknown) => Promise<void>;
  recall: <T = unknown>(key: string) => Promise<T | null>;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export const WorkbenchProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const [connectionId, setConnectionId] = useState('');
  const [connectionName, setConnectionName] = useState('Kubernetes');
  const [availableConnections, setAvailableConnections] = useState<OwnedConnectionSummary[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectingConnectionId, setConnectingConnectionId] = useState('');
  const [connectError, setConnectError] = useState('');
  const [locale, setLocale] = useState<LocaleKey>('zh-CN');
  const [hostAppearance, setHostAppearance] = useState<'light' | 'dark'>(() => readHostAppearance().appearance);
  const [themeMode, setThemeModeState] = useState<ThemeMode>('auto');
  const [themeTokens, setThemeTokens] = useState<Record<string, string>>({});
  const isDark = themeMode === 'auto' ? hostAppearance === 'dark' : themeMode === 'dark';
  const [refreshTick, setRefreshTick] = useState(0);
  const [status, setStatus] = useState<ClusterStatus | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [clusterMetaMap, setClusterMetaMap] = useState<Record<string, ClusterCardMeta>>({});
  const [namespaces, setNamespaces] = useState<NamespaceSummary[]>([]);
  const [namespacesLoading, setNamespacesLoading] = useState(false);
  const [namespace, setNamespaceState] = useState('');
  const [pinnedItems, setPinnedItems] = useState<PinnedItem[]>([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  const [podLogTarget, setPodLogTarget] = useState<PodLogTarget | null>(null);
  const [podExecTarget, setPodExecTarget] = useState<PodExecTarget | null>(null);
  const [podFileBrowserTarget, setPodFileBrowserTarget] = useState<PodFileBrowserTarget | null>(null);
  const [portForwardTarget, setPortForwardTarget] = useState<PortForwardTarget | null>(null);
  const [workloadTarget, setWorkloadTarget] = useState<WorkloadTarget | null>(null);
  const [podDetailTarget, setPodDetailTarget] = useState<PodDetailTarget | null>(null);
  const [nodeDetailTarget, setNodeDetailTarget] = useState<string | null>(null);
  const [yamlTarget, setYamlTarget] = useState<YamlTarget | null>(null);
  const [createResourceOpen, setCreateResourceOpen] = useState(false);

  const mountedRef = useRef(true);
  const connectSeqRef = useRef(0);
  const connectionIdRef = useRef('');
  connectionIdRef.current = connectionId;
  const availableConnectionsRef = useRef<OwnedConnectionSummary[]>([]);
  availableConnectionsRef.current = availableConnections;

  const resetScopedState = useCallback(() => {
    setStatus(null);
    setNamespaces([]);
    setNamespacesLoading(false);
    setNamespaceState('');
    setPodLogTarget(null);
    setPodExecTarget(null);
    setPodFileBrowserTarget(null);
    setPortForwardTarget(null);
    setWorkloadTarget(null);
    setPodDetailTarget(null);
    setNodeDetailTarget(null);
    setYamlTarget(null);
  }, []);

  const activateConnection = useCallback((id: string, name?: string) => {
    const trimmed = String(id || '').trim();
    if (!trimmed) return;
    const known = availableConnectionsRef.current.find((c) => c.id === trimmed);
    const resolvedName = (name || known?.name || 'Kubernetes').trim() || 'Kubernetes';
    if (trimmed !== connectionIdRef.current) {
      resetScopedState();
    }
    connectionIdRef.current = trimmed;
    setConnectionId(trimmed);
    setConnectionName(resolvedName);
    setConnectError('');
    void storageSet(LAST_CONNECTION_STORAGE_KEY, trimmed);
    void setWorkbenchTitle(resolvedName);
  }, [resetScopedState]);

  const selectConnection = useCallback(async (targetId: string, opts?: { name?: string; forceReconnect?: boolean }) => {
    const trimmed = String(targetId || '').trim();
    if (!trimmed) return;
    const seq = ++connectSeqRef.current;
    const known = availableConnectionsRef.current.find((c) => c.id === trimmed);
    const displayName = (opts?.name || known?.name || 'Kubernetes').trim() || 'Kubernetes';

    if (known?.connected && !opts?.forceReconnect) {
      activateConnection(trimmed, displayName);
      if (mountedRef.current && seq === connectSeqRef.current) {
        setConnectingConnectionId('');
      }
      return;
    }

    setConnectError('');
    setConnectingConnectionId(trimmed);
    try {
      await reopenOwnedConnection(trimmed);
      if (!mountedRef.current || seq !== connectSeqRef.current) return;
      const updated = availableConnectionsRef.current.map((item) =>
        item.id === trimmed ? { ...item, connected: true } : item,
      );
      availableConnectionsRef.current = updated;
      setAvailableConnections(updated);
      activateConnection(trimmed, displayName);
    } catch (err) {
      if (!mountedRef.current || seq !== connectSeqRef.current) return;
      setConnectError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current && seq === connectSeqRef.current) {
        setConnectingConnectionId('');
      }
    }
  }, [activateConnection]);

  const refreshConnections = useCallback(async () => {
    setConnectionsLoading(true);
    try {
      const list = await listOwnedConnections();
      if (mountedRef.current) {
        availableConnectionsRef.current = list;
        setAvailableConnections(list);
      }
      return list;
    } finally {
      if (mountedRef.current) setConnectionsLoading(false);
    }
  }, []);

  const applyHostTheme = useCallback((explicit?: string | { appearance?: string; tokens?: Record<string, string> }) => {
    const resolved = readHostAppearance(explicit);
    setHostAppearance(resolved.appearance);
    if (resolved.tokens) setThemeTokens(resolved.tokens);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void (async () => {
      const savedTheme =
        (await storageGet<ThemeMode>('global:themeMode')) ??
        (await storageGet<ThemeMode>('theme-mode'));
      if (!mountedRef.current) return;
      if (savedTheme === 'auto' || savedTheme === 'light' || savedTheme === 'dark') {
        setThemeModeState(savedTheme);
      }
      const savedMeta = await storageGet<unknown>(CLUSTER_META_STORAGE_KEY);
      if (mountedRef.current && savedMeta) {
        setClusterMetaMap(normalizeClusterMetaMap(savedMeta));
      }
    })();

    void (async () => {
      const host = await waitForHost();
      if (!mountedRef.current) return;
      setLocale(normalizeLocale(host.locale));
      applyHostTheme(host.theme);

      const list = await listOwnedConnections();
      if (!mountedRef.current) return;
      availableConnectionsRef.current = list;
      setAvailableConnections(list);

      const ctxConnId = String(host.context.connectionId || '').trim();
      const ctxConnName = String(host.context.connectionName || '').trim();
      const lastId = await storageGet<string>(LAST_CONNECTION_STORAGE_KEY);
      const initialId = resolveInitialConnection(ctxConnId, list, lastId);

      setReady(true);
      if (initialId) {
        if (ctxConnId) {
          activateConnection(ctxConnId, ctxConnName || undefined);
        } else {
          await selectConnection(initialId);
        }
      }
    })();

    const onEnv = (event: Event) => {
      const detail = (event as CustomEvent<{
        locale?: string;
        appearance?: string;
        theme?: string | { appearance?: string; tokens?: Record<string, string> };
      }>).detail;
      if (detail?.locale) setLocale(normalizeLocale(detail.locale));
      if (detail?.theme || detail?.appearance) {
        applyHostTheme(detail.theme ?? detail.appearance);
      } else {
        applyHostTheme();
      }
    };
    window.addEventListener('dbx-plugin-env', onEnv);

    const observer = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          if (!mountedRef.current) return;
          const attrTheme = document.documentElement.getAttribute('data-dbx-theme');
          if (attrTheme) {
            applyHostTheme(attrTheme);
          } else {
            applyHostTheme();
          }
        })
      : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-dbx-theme', 'class'],
    });

    const offEvent = window.dbxPlugin?.onEvent?.((evt) => {
      if (!mountedRef.current || !evt || typeof evt !== 'object') return;
      const rec = evt as {
        locale?: string;
        appearance?: string;
        theme?: string | { appearance?: string; tokens?: Record<string, string> };
        detail?: {
          locale?: string;
          appearance?: string;
          theme?: string | { appearance?: string; tokens?: Record<string, string> };
        };
      };
      const payload = rec.detail || rec;
      if (payload.locale) setLocale(normalizeLocale(payload.locale));
      if (payload.theme || payload.appearance) {
        applyHostTheme(payload.theme ?? payload.appearance);
      }
    });

    const media = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (!mountedRef.current || hasExplicitHostTheme()) return;
      setHostAppearance(e.matches ? 'dark' : 'light');
    };
    media?.addEventListener?.('change', onMediaChange);

    const offCtx = window.dbxPlugin?.onContext?.((nextCtx) => {
      if (!mountedRef.current || !nextCtx) return;
      const nextId = String(nextCtx.connectionId || '').trim();
      const nextName = nextCtx.connectionName ? String(nextCtx.connectionName).trim() : undefined;
      if (nextId) {
        activateConnection(nextId, nextName);
        void refreshConnections();
      } else if (nextName) {
        setConnectionName(nextName);
      }
    });

    return () => {
      mountedRef.current = false;
      window.removeEventListener('dbx-plugin-env', onEnv);
      observer?.disconnect();
      media?.removeEventListener?.('change', onMediaChange);
      offEvent?.();
      offCtx?.();
    };
  }, [activateConnection, applyHostTheme, refreshConnections, selectConnection]);

  useEffect(() => {
    const attr = isDark ? 'dark' : 'light';
    document.documentElement.setAttribute('data-k8s-theme', attr);
    document.documentElement.style.colorScheme = attr;
  }, [isDark]);

  const setThemeMode = useCallback((mode: ThemeMode) => {
    setThemeModeState(mode);
    void storageSet('global:themeMode', mode);
  }, []);

  const remember = useCallback(async (key: string, value: unknown) => {
    const scope = connectionIdRef.current || 'global';
    await storageSet(`${scope}:${key}`, value);
  }, []);

  const recall = useCallback(async <T = unknown>(key: string): Promise<T | null> => {
    const scope = connectionIdRef.current || 'global';
    return storageGet<T>(`${scope}:${key}`);
  }, []);

  const setNamespace = useCallback((ns: string) => {
    const trimmed = String(ns || '').trim();
    setNamespaceState(trimmed);
    void remember(NAMESPACE_STORAGE_KEY, trimmed);
  }, [remember]);

  const recordClusterMeta = useCallback((cid: string, st: ClusterStatus) => {
    setClusterMetaMap((prev) => {
      const next = mergeClusterMeta(prev, cid, {
        gitVersion: st.gitVersion,
        serverUrl: st.serverUrl,
        authMode: st.authMode,
        contextName: st.contextName,
        lastConnectedAt: Date.now(),
      });
      void storageSet(CLUSTER_META_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const reloadMeta = useCallback(async () => {
    const cid = connectionIdRef.current;
    if (!cid) return;
    setMetaLoading(true);
    try {
      const st = await invokeRPC<ClusterStatus>('k8s/status', { connectionId: cid });
      if (mountedRef.current && connectionIdRef.current === cid) {
        setStatus(st);
        recordClusterMeta(cid, st);
      }
    } catch {
      // Ignore gracefully when disconnected.
    } finally {
      if (mountedRef.current && connectionIdRef.current === cid) {
        setMetaLoading(false);
      }
    }
    setNamespacesLoading(true);
    try {
      const res = await invokeRPC<{ items: NamespaceSummary[] }>('k8s/namespaces/list', { connectionId: cid });
      if (mountedRef.current && connectionIdRef.current === cid) {
        setNamespaces(res.items || []);
      }
    } catch {
      // Ignore RBAC 403 on cluster-scoped namespaces gracefully.
    } finally {
      if (mountedRef.current && connectionIdRef.current === cid) {
        setNamespacesLoading(false);
      }
    }
  }, [recordClusterMeta]);

  const reconnect = useCallback(async () => {
    const cid = connectionIdRef.current;
    if (!cid) return;
    const st = await invokeRPC<ClusterStatus>('k8s/reconnect', { connectionId: cid });
    if (mountedRef.current && connectionIdRef.current === cid) {
      setStatus(st);
      recordClusterMeta(cid, st);
      setRefreshTick((n) => n + 1);
    }
  }, [recordClusterMeta]);

  useEffect(() => {
    if (!connectionId) return;
    void (async () => {
      const savedNS = await storageGet<string>(`${connectionId}:${NAMESPACE_STORAGE_KEY}`);
      if (mountedRef.current && connectionIdRef.current === connectionId && savedNS !== null) {
        setNamespaceState(savedNS);
      }
      const savedPins = await storageGet<PinnedItem[]>(`${connectionId}:${PINNED_STORAGE_KEY}`);
      if (mountedRef.current && connectionIdRef.current === connectionId) {
        setPinnedItems(normalizePinnedItems(savedPins));
      }
    })();
    void reloadMeta();
  }, [connectionId, reloadMeta]);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
    void reloadMeta();
  }, [reloadMeta]);

  const isPinned = useCallback((kind: PinnedItemKind, key: string) => isItemPinned(pinnedItems, kind, key), [pinnedItems]);

  const togglePin = useCallback((item: PinnedItem) => {
    let added = false;
    setPinnedItems((prev) => {
      const res = togglePinnedItem(prev, item);
      added = res.pinned;
      void remember(PINNED_STORAGE_KEY, res.next);
      return res.next;
    });
    return added;
  }, [remember]);

  const unpinItem = useCallback((kind: PinnedItemKind, key: string) => {
    setPinnedItems((prev) => {
      const next = removePinnedItem(prev, kind, key);
      void remember(PINNED_STORAGE_KEY, next);
      return next;
    });
  }, [remember]);

  const t = useMemo(() => getMessages(locale), [locale]);

  const value = useMemo<WorkbenchContextValue>(() => ({
    ready,
    connectionId,
    connectionName,
    availableConnections,
    connectionsLoading,
    connectingConnectionId,
    connectError,
    refreshConnections,
    selectConnection,
    locale,
    t,
    isDark,
    hostAppearance,
    themeMode,
    setThemeMode,
    themeTokens,
    refreshTick,
    triggerRefresh,
    status,
    metaLoading,
    clusterMetaMap,
    namespaces,
    namespacesLoading,
    namespace,
    setNamespace,
    reloadMeta,
    reconnect,
    switcherOpen,
    openSwitcher: () => setSwitcherOpen(true),
    closeSwitcher: () => setSwitcherOpen(false),
    podLogTarget,
    openPodLogs: setPodLogTarget,
    closePodLogs: () => setPodLogTarget(null),
    podExecTarget,
    openPodExec: setPodExecTarget,
    closePodExec: () => setPodExecTarget(null),
    podFileBrowserTarget,
    openPodFileBrowser: setPodFileBrowserTarget,
    closePodFileBrowser: () => setPodFileBrowserTarget(null),
    portForwardTarget,
    openPortForward: setPortForwardTarget,
    closePortForward: () => setPortForwardTarget(null),
    workloadTarget,
    openWorkloadDetail: setWorkloadTarget,
    closeWorkloadDetail: () => setWorkloadTarget(null),
    podDetailTarget,
    openPodDetail: setPodDetailTarget,
    closePodDetail: () => setPodDetailTarget(null),
    nodeDetailTarget,
    openNodeDetail: setNodeDetailTarget,
    closeNodeDetail: () => setNodeDetailTarget(null),
    yamlTarget,
    openYaml: setYamlTarget,
    closeYaml: () => setYamlTarget(null),
    createResourceOpen,
    openCreateResource: () => setCreateResourceOpen(true),
    closeCreateResource: () => setCreateResourceOpen(false),
    pinnedItems,
    isPinned,
    togglePin,
    unpinItem,
    remember,
    recall,
  }), [
    ready, connectionId, connectionName, availableConnections, connectionsLoading, connectingConnectionId,
    connectError, refreshConnections, selectConnection, locale, t, isDark, hostAppearance, themeMode,
    setThemeMode, themeTokens, refreshTick, triggerRefresh, status, clusterMetaMap, namespaces, namespace, setNamespace,
    reloadMeta, reconnect, switcherOpen, podLogTarget, podExecTarget, podFileBrowserTarget, portForwardTarget, workloadTarget, podDetailTarget, nodeDetailTarget, yamlTarget, createResourceOpen,
    namespacesLoading,
    metaLoading,
    pinnedItems, isPinned, togglePin, unpinItem, remember, recall,
  ]);

  return <WorkbenchContext.Provider value={value}>{children}</WorkbenchContext.Provider>;
};

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) throw new Error('useWorkbench must be used inside WorkbenchProvider');
  return ctx;
}
