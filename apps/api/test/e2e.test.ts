import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  BillSummary,
  CashSessionSummary,
  DashboardSummary,
  KitchenBoard,
  Order,
} from '@restmai/shared';
import { productId, tableId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  CASHIER,
  KITCHEN,
  MANAGER,
  WAITER,
  type TestContext,
} from './helpers';

/**
 * Flujo crítico completo por HTTP: pedido, cocina, cobro mixto, cierre de caja
 * y panel. El flujo offline (cola en IndexedDB) se prueba en apps/web.
 */

let context: TestContext;
let waiterToken: string;
let kitchenToken: string;
let cashierToken: string;
let managerToken: string;
let orderId: string;
let billTotalCents: number;

const from = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
const to = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

async function dashboard(): Promise<DashboardSummary> {
  const response = await context.app.inject({
    method: 'GET',
    url: `/api/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&tzOffsetMinutes=0`,
    headers: bearer(managerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as DashboardSummary;
}

beforeAll(async () => {
  context = createTestContext();
  waiterToken = await loginAs(context.app, WAITER);
  kitchenToken = await loginAs(context.app, KITCHEN);
  cashierToken = await loginAs(context.app, CASHIER);
  managerToken = await loginAs(context.app, MANAGER);
});

afterAll(async () => {
  await context.close();
});

describe('flujo crítico de punta a punta', () => {
  it('toma un pedido, lo prepara, lo cobra en dos medios y cierra la caja', async () => {
    /* ------------------------------ Caja ----------------------------- */
    const openCash = await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 10000 },
    });
    expect(openCash.statusCode).toBe(201);

    /* ---------------------------- Pedido ---------------------------- */
    const open = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(2), guestCount: 4 },
    });
    expect(open.statusCode).toBe(201);
    orderId = (open.json() as Order).id;

    for (const payload of [
      { productId: productId(0), quantity: 2 },
      { productId: productId(16), quantity: 2 },
    ]) {
      const add = await context.app.inject({
        method: 'POST',
        url: `/api/orders/${orderId}/items`,
        headers: bearer(waiterToken),
        payload,
      });
      expect(add.statusCode).toBe(200);
    }

    const send = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/send`,
      headers: bearer(waiterToken),
    });
    expect(send.statusCode).toBe(200);

    /* ----------------------------- Cocina --------------------------- */
    const board = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=kitchen',
      headers: bearer(kitchenToken),
    });
    const kitchenTicket = (board.json() as KitchenBoard).tickets.find(
      (ticket) => ticket.orderId === orderId,
    );
    expect(kitchenTicket).toBeDefined();

    for (const action of ['start', 'ready']) {
      const response = await context.app.inject({
        method: 'POST',
        url: `/api/tickets/${kitchenTicket!.id}/${action}`,
        headers: bearer(kitchenToken),
      });
      expect(response.statusCode).toBe(200);
    }

    /* ----------------------------- Cobro ---------------------------- */
    const billResponse = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(cashierToken),
    });
    const bill = billResponse.json() as BillSummary;
    billTotalCents = bill.totalCents;
    expect(billTotalCents).toBeGreaterThan(0);

    const first = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: bearer(cashierToken),
      payload: { method: 'cash', amountCents: 5000, tipCents: 500 },
    });
    expect(first.statusCode).toBe(200);
    expect((first.json() as { closed: boolean }).closed).toBe(false);

    const cardKey = 'e2e-card-payment-0001';
    const card = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: { ...bearer(cashierToken), 'idempotency-key': cardKey },
      payload: { method: 'card', amountCents: billTotalCents - 5000 },
    });
    expect(card.statusCode).toBe(200);
    expect((card.json() as { closed: boolean }).closed).toBe(true);

    // Reintento de la misma operación: el servidor devuelve la respuesta original.
    const replay = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: { ...bearer(cashierToken), 'idempotency-key': cardKey },
      payload: { method: 'card', amountCents: billTotalCents - 5000 },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(card.json());

    const closedOrder = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    expect((closedOrder.json() as Order).status).toBe('closed');

    /* --------------------------- Cierre ----------------------------- */
    const close = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload: { countedCents: 10000 + 5000 + 500 },
    });
    expect(close.statusCode).toBe(200);
    expect(close.json() as CashSessionSummary).toMatchObject({
      expectedCashCents: 15500,
      countedCents: 15500,
      differenceCents: 0,
    });

    /* --------------------------- Panel ------------------------------ */
    const summary = await dashboard();
    expect(summary.salesCents).toBe(billTotalCents);
    expect(summary.ticketsCount).toBe(1);
    expect(summary.occupiedTables).toBe(0);
    expect(summary.alerts.cashDifferences).toHaveLength(0);

    const waiterCash = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(waiterToken),
    });
    expect(waiterCash.statusCode).toBe(403);
  });
});
