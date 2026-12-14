import { useEffect, useState } from 'react';
import { subscribeOutboxStatus, type OutboxStatus } from '../lib/offline';

/**
 * Indicador de conexión y de la cola offline: solo aparece cuando hay algo
 * que contar (sin conexión, operaciones pendientes o sincronizando).
 */
export function OfflineIndicator() {
  const [status, setStatus] = useState<OutboxStatus | null>(null);

  useEffect(() => subscribeOutboxStatus(setStatus), []);

  if (!status) return null;

  const offline = !status.online;
  const visible = offline || status.pending > 0 || status.syncing;
  if (!visible) return null;

  return (
    <span
      className={`offline-chip ${offline ? 'is-offline' : status.syncing ? 'is-syncing' : 'is-pending'}`}
      title={status.lastError ?? undefined}
      role="status"
    >
      <span className="status-dot" aria-hidden="true" />
      <span>{offline ? 'Sin conexión' : status.syncing ? 'Sincronizando…' : 'En línea'}</span>
      {status.pending > 0 && <strong>{status.pending} en cola</strong>}
    </span>
  );
}
