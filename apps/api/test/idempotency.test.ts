import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BillSummary, Order } from '@restmai/shared';
import { productId, tableId } from '../src/db/seed-data';
import { bearer, createTestContext, loginAs, CASHIER, WAITER, type TestContext } from './helpers';

let context: TestContext;
let waiterToken: string;
let cashierToken: string;
let orderId: string;

function headers(token: string, key: string) {
  return { ...bearer(token), 'idempotency-key': key };
}

beforeAll(async () => {
  context = createTestContext();
  waiterToken = await loginAs(context.app, WAITER);
  cashierToken = await loginAs(context.app, CASHIER);
});

afterAll(async () => {
  await context.close();
});

describe('idempotencia de la cola offline', () => {
  it('abre la mesa una sola vez aunque se reenvíe la operación', async () => {
    const key = 'op-open-table-0001';
    const first = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: headers(waiterToken, key),
      payload: { tableId: tableId(0), guestCount: 2 },
    });
    expect(first.statusCode).toBe(201);
    orderId = (first.json() as Order).id;

    const replay = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: headers(waiterToken, key),
      payload: { tableId: tableId(0), guestCount: 2 },
    });
    expect(replay.statusCode).toBe(201);
    expect((replay.json() as Order).id).toBe(orderId);

    const tablesResponse = await context.app.inject({
      method: 'GET',
      url: '/api/tables',
      headers: bearer(waiterToken),
    });
    const tables = (tablesResponse.json() as Array<{ tables: Array<{ status: string }> }>).flatMap(
      (area) => area.tables,
    );
    expect(tables.filter((table) => table.status === 'occupied')).toHaveLength(1);
  });

  it('no duplica ítems al reenviar la misma operación', async () => {
    const key = 'op-add-item-0001';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await context.app.inject({
        method: 'POST',
        url: `/api/orders/${orderId}/items`,
        headers: headers(waiterToken, key),
        payload: { productId: productId(0), quantity: 2 },
      });
      expect(response.statusCode).toBe(200);
    }

    const order = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    const body = order.json() as Order;
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ quantity: 2 });
  });

  it('libera la clave si la operación falla y permite corregirla', async () => {
    const key = 'op-fix-and-retry-0001';
    const failed = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: headers(waiterToken, key),
      payload: { productId: '00000000-0000-4000-8000-000000000099', quantity: 1 },
    });
    expect(failed.statusCode).toBe(404);

    const retry = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: headers(waiterToken, key),
      payload: { productId: productId(16), quantity: 1 },
    });
    expect(retry.statusCode).toBe(200);
  });

  it('registra un pago una sola vez con la misma clave', async () => {
    await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 0 },
    });

    const billResponse = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(cashierToken),
    });
    const bill = billResponse.json() as BillSummary;
    const amount = Math.min(1000, bill.dueCents);

    const key = 'op-payment-0001';
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await context.app.inject({
        method: 'POST',
        url: `/api/orders/${orderId}/payments`,
        headers: headers(cashierToken, key),
        payload: { method: 'cash', amountCents: amount },
      });
      expect(response.statusCode).toBe(200);
    }

    const after = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(cashierToken),
    });
    const updated = after.json() as BillSummary;
    expect(updated.payments).toHaveLength(1);
    expect(updated.paidCents).toBe(amount);
  });

  it('dos mozos cargan ítems en la misma mesa sin pisarse', async () => {
    const before = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    const initial = (before.json() as Order).items.length;

    // Mozo A, online.
    const a = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: headers(waiterToken, 'op-waiter-a-0001'),
      payload: { productId: productId(0), quantity: 1 },
    });
    expect(a.statusCode).toBe(200);

    // Mozo B estaba offline: su operación se reenvía después.
    const b = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: headers(waiterToken, 'op-waiter-b-0001'),
      payload: { productId: productId(16), quantity: 2 },
    });
    expect(b.statusCode).toBe(200);

    const after = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    const order = after.json() as Order;
    // Merge por ítem: los dos aportes conviven.
    expect(order.items).toHaveLength(initial + 2);
    expect(order.items.some((item) => item.quantity === 2)).toBe(true);
  });

  it('el cierre de caja reenviado devuelve la misma respuesta', async () => {
    const key = 'op-cash-close-0001';
    const payload = { countedCents: 0, notes: 'Cierre de prueba' };

    const first = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: headers(cashierToken, key),
      payload,
    });
    expect(first.statusCode).toBe(200);

    const replay = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: headers(cashierToken, key),
      payload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(first.json());

    // Sin la clave, el servidor gana: la caja ya está cerrada.
    const again = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload,
    });
    expect(again.statusCode).toBe(409);
  });

  it('sin clave la operación se ejecuta normalmente', async () => {
    const before = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    const count = (before.json() as Order).items.length;

    await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: bearer(waiterToken),
      payload: { productId: productId(16), quantity: 1 },
    });

    const after = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    expect((after.json() as Order).items).toHaveLength(count + 1);
  });
});
