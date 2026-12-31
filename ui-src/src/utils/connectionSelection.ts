import type { OwnedConnectionSummary } from '../bridge/dbx';

export const LAST_CONNECTION_STORAGE_KEY = 'last-connection-id';

export function resolveInitialConnection(
  contextConnectionId: string,
  connections: OwnedConnectionSummary[],
  lastConnectionId?: string | null,
): string | null {
  const ctxId = (contextConnectionId || '').trim();
  if (ctxId) return ctxId;
  if (connections.length === 0) return null;
  const last = (lastConnectionId || '').trim();
  if (last && connections.some((c) => c.id === last)) {
    return last;
  }
  const connected = connections.find((c) => c.connected);
  return connected ? connected.id : connections[0].id;
}
