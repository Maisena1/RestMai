import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  OfflineDatabase,
  clearOutbox,
  enqueueOperation,
  flushOutbox,
  listOutbox,
  readSnapshot,
  saveSnapshot,
  setOfflineDatabase,
  type OutboxOperation,
} from '../src/lib/offline';
import { api } from '../src/lib/api';

let db: OfflineDatabase;

beforeEach(async () => {
  db = new OfflineDatabase(`test-${crypto.randomUUID()}`);
  setOfflineDatabase(db);
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function operation(
  operationId: string,
): Pick<OutboxOperation, 'operationId' | 'method' | 'path' | 'label'> {
  return { operationId, method: 'POST', path: `/op/${operationId}`, label: operationId };
}

describe('snapshots offline', () => {
  it('guarda y lee la última respuesta de una ruta', async () => {
    expect(await readSnapshot('/tables')).toBeNull();
    await saveSnapshot('/tables', [{ id: 'a' }]);
    expect(await readSnapshot('/tables')).toEqual([{ id: 'a' }]);
  });
});

describe('cola offline', () => {
  it('reenvía en orden y se detiene si la red sigue caída', async () => {
    const calls: string[] = [];
    let failing = true;
    const sender = async (item: OutboxOperation) => {
      calls.push(item.operationId);
      if (failing) {
        failing = false;
        return { ok: false, retryable: true, error: 'sin red' };
      }
      return { ok: true };
    };

    await enqueueOperation(operation('a'));
    await enqueueOperation(operation('b'));

    const first = await flushOutbox(sender);
    expect(first.sent).toBe(0);
    expect(calls).toEqual(['a']);

    const second = await flushOutbox(sender);
    expect(second.sent).toBe(2);
    expect(calls).toEqual(['a', 'a', 'b']);
    expect(await listOutbox()).toHaveLength(0);
  });

  it('no reintenta lo que el servidor rechazó y sigue con lo demás', async () => {
    await enqueueOperation(operation('rota'));
    await enqueueOperation(operation('buena'));

    const result = await flushOutbox(async (item) =>
      item.operationId === 'rota'
        ? { ok: false, retryable: false, error: 'La mesa ya está cerrada' }
        : { ok: true },
    );
    expect(result).toEqual({ sent: 1, failed: 1 });

    const remaining = await listOutbox();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).toMatchObject({
      operationId: 'rota',
      status: 'error',
      error: 'La mesa ya está cerrada',
    });

    const calls: string[] = [];
    await flushOutbox(async (item) => {
      calls.push(item.operationId);
      return { ok: true };
    });
    expect(calls).toHaveLength(0);
  });

  it('deduplica por operationId (reenvío del mismo trabajo)', async () => {
    await enqueueOperation(operation('misma'));
    await enqueueOperation(operation('misma'));
    expect(await listOutbox()).toHaveLength(1);
  });

  it('vacía la cola al limpiarla', async () => {
    await enqueueOperation(operation('a'));
    await clearOutbox();
    expect(await listOutbox()).toHaveLength(0);
  });

  it('encola una escritura cuando se corta la red a mitad de un pedido', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;

    try {
      await expect(
        api.orders.addItem('00000000-0000-4000-8000-000000000001', {
          productId: '00000000-0000-4000-8000-000000000002',
          quantity: 1,
        }),
      ).rejects.toMatchObject({ code: 'OFFLINE_QUEUED' });
    } finally {
      globalThis.fetch = original;
    }

    const queued = await listOutbox();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({
      method: 'POST',
      path: '/orders/00000000-0000-4000-8000-000000000001/items',
      status: 'pending',
    });

    // Al volver la conexión se reenvía una sola vez con su operationId.
    const sent: OutboxOperation[] = [];
    await flushOutbox(async (item) => {
      sent.push(item);
      return { ok: true };
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.operationId).toBe(queued[0]!.operationId);
    expect(await listOutbox()).toHaveLength(0);
  });
});
