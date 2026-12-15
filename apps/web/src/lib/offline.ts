import Dexie, { type Table } from 'dexie';

/**
 * Capa offline (Fase 6).
 *
 * Toda escritura que no llega al servidor se guarda en la cola `outbox` de
 * IndexedDB con un `operationId` único. Al reconectar se reenvía en orden y la
 * API es idempotente por esa clave: el mismo trabajo nunca se aplica dos veces.
 * Las lecturas exitosas se cachean como snapshots para poder seguir navegando
 * sin conexión.
 */

export type OutboxMethod = 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface OutboxOperation {
  operationId: string;
  method: OutboxMethod;
  /** Ruta relativa a `/api`, por ejemplo `/orders/123/items`. */
  path: string;
  body?: unknown;
  label: string;
  createdAt: string;
  attempts: number;
  status: 'pending' | 'error';
  error?: string;
}

export interface OfflineSnapshot {
  path: string;
  data: unknown;
  savedAt: string;
}

export class OfflineDatabase extends Dexie {
  outbox!: Table<OutboxOperation, string>;
  snapshots!: Table<OfflineSnapshot, string>;

  constructor(name = 'restmai-offline') {
    super(name);
    this.version(1).stores({
      outbox: 'operationId, createdAt, status',
      snapshots: 'path',
    });
  }
}

let database = new OfflineDatabase();

/** Solo para tests: permite usar una base aislada por suite. */
export function setOfflineDatabase(next: OfflineDatabase): void {
  database = next;
}

/* ------------------------------------------------------------------ */
/* Estado observable                                                  */
/* ------------------------------------------------------------------ */

export interface OutboxStatus {
  online: boolean;
  pending: number;
  syncing: boolean;
  lastError: string | null;
}

function isOnline(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.onLine !== 'boolean') return true;
  return navigator.onLine;
}

let status: OutboxStatus = {
  online: isOnline(),
  pending: 0,
  syncing: false,
  lastError: null,
};

const statusListeners = new Set<(value: OutboxStatus) => void>();

function emit(patch: Partial<OutboxStatus>): void {
  status = { ...status, ...patch };
  for (const listener of statusListeners) listener(status);
}

export function getOutboxStatus(): OutboxStatus {
  return status;
}

export function subscribeOutboxStatus(listener: (value: OutboxStatus) => void): () => void {
  statusListeners.add(listener);
  listener(status);
  return () => {
    statusListeners.delete(listener);
  };
}

export async function refreshOutboxStatus(): Promise<void> {
  const pending = await database.outbox.where('status').equals('pending').count();
  emit({ pending, online: isOnline() });
}

function dispatch(name: string): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(name));
}

/* ------------------------------------------------------------------ */
/* Cola                                                               */
/* ------------------------------------------------------------------ */

export async function enqueueOperation(
  operation: Pick<OutboxOperation, 'operationId' | 'method' | 'path' | 'body' | 'label'>,
): Promise<OutboxOperation> {
  const full: OutboxOperation = {
    ...operation,
    createdAt: new Date().toISOString(),
    attempts: 0,
    status: 'pending',
  };
  await database.outbox.put(full);
  await refreshOutboxStatus();
  dispatch('restmai:outbox');
  return full;
}

export async function listOutbox(): Promise<OutboxOperation[]> {
  return database.outbox.orderBy('createdAt').toArray();
}

export async function clearOutbox(): Promise<void> {
  await database.outbox.clear();
  await refreshOutboxStatus();
}

/**
 * Descarta operaciones de autenticación que hayan quedado encoladas por
 * versiones anteriores. El PIN de login nunca debe vivir en IndexedDB.
 */
export async function dropAuthOperations(): Promise<number> {
  const stale = await database.outbox
    .filter((operation) => operation.path.startsWith('/auth'))
    .toArray();
  if (stale.length > 0) {
    await database.outbox.bulkDelete(stale.map((operation) => operation.operationId));
    await refreshOutboxStatus();
  }
  return stale.length;
}

/* ------------------------------------------------------------------ */
/* Snapshots de lectura                                               */
/* ------------------------------------------------------------------ */

export async function saveSnapshot(path: string, data: unknown): Promise<void> {
  await database.snapshots.put({ path, data, savedAt: new Date().toISOString() });
}

export async function readSnapshot<T>(path: string): Promise<T | null> {
  const row = await database.snapshots.get(path);
  return row ? (row.data as T) : null;
}

/* ------------------------------------------------------------------ */
/* Sincronización                                                     */
/* ------------------------------------------------------------------ */

export interface OutboxSendResult {
  ok: boolean;
  /** true = conviene reintentar (sin conexión, 5xx); false = el servidor lo rechazó. */
  retryable?: boolean;
  error?: string;
}

export type OutboxSender = (operation: OutboxOperation) => Promise<OutboxSendResult>;

const TOKEN_KEY = 'restmai.token';
const API_BASE = import.meta.env.VITE_API_URL?.replace(/\/$/, '') ?? '';

async function defaultSender(operation: OutboxOperation): Promise<OutboxSendResult> {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'idempotency-key': operation.operationId,
  };
  const token = typeof window === 'undefined' ? null : window.localStorage.getItem(TOKEN_KEY);
  if (token) headers.authorization = `Bearer ${token}`;
  if (operation.body !== undefined) headers['content-type'] = 'application/json';

  try {
    const response = await fetch(`${API_BASE}/api${operation.path}`, {
      method: operation.method,
      headers,
      body: operation.body === undefined ? undefined : JSON.stringify(operation.body),
    });
    if (response.ok) return { ok: true };
    if (response.status >= 500 || response.status === 429) {
      return {
        ok: false,
        retryable: true,
        error: `El servidor respondió ${response.status}: se reintenta`,
      };
    }
    let message = `El servidor rechazó la operación (${response.status})`;
    try {
      const payload = (await response.json()) as { error?: { message?: string } };
      if (payload.error?.message) message = payload.error.message;
    } catch {
      // Sin cuerpo JSON: queda el mensaje genérico.
    }
    return { ok: false, retryable: false, error: message };
  } catch (error) {
    return {
      ok: false,
      retryable: true,
      error: error instanceof Error ? error.message : 'Sin conexión',
    };
  }
}

export interface FlushResult {
  sent: number;
  failed: number;
}

let flushing: Promise<FlushResult> | null = null;

/** Reenvía la cola en orden. Si una operación no es reintentable, sigue con la próxima. */
export function flushOutbox(sender: OutboxSender = defaultSender): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = doFlush(sender).finally(() => {
    flushing = null;
  });
  return flushing;
}

async function doFlush(sender: OutboxSender): Promise<FlushResult> {
  emit({ syncing: true, online: isOnline() });
  let sent = 0;
  let failed = 0;

  try {
    const operations = await database.outbox.where('status').equals('pending').sortBy('createdAt');
    for (const operation of operations) {
      let result: OutboxSendResult;
      try {
        result = await sender(operation);
      } catch (error) {
        result = {
          ok: false,
          retryable: true,
          error: error instanceof Error ? error.message : 'Error de red',
        };
      }

      if (result.ok) {
        await database.outbox.delete(operation.operationId);
        sent += 1;
        continue;
      }

      await database.outbox.update(operation.operationId, {
        attempts: operation.attempts + 1,
        ...(result.retryable
          ? {}
          : { status: 'error' as const, error: result.error ?? 'Error del servidor' }),
      });

      if (result.retryable) {
        emit({ lastError: result.error ?? 'Sin conexión con el servidor' });
        break;
      }
      failed += 1;
    }
  } finally {
    const pending = await database.outbox.where('status').equals('pending').count();
    emit({
      syncing: false,
      pending,
      online: isOnline(),
      ...(sent > 0 ? { lastError: null } : {}),
    });
  }

  if (sent > 0) dispatch('restmai:synced');
  return { sent, failed };
}

/**
 * Escucha la reconexión y reintenta cada 30 s mientras haya operaciones
 * pendientes. Devuelve la función para desmontarlo.
 */
export function startOfflineSync(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onOnline = () => {
    emit({ online: true });
    void flushOutbox();
  };
  const onOffline = () => emit({ online: false });

  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  const interval = window.setInterval(() => {
    if (isOnline() && getOutboxStatus().pending > 0) void flushOutbox();
  }, 30_000);

  void dropAuthOperations().catch(() => {
    // Sin IndexedDB no hay nada que limpiar.
  });

  void refreshOutboxStatus().then(() => {
    if (isOnline() && getOutboxStatus().pending > 0) void flushOutbox();
  });

  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.clearInterval(interval);
  };
}
