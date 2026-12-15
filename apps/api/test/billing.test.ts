import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  BillSummary,
  CashSessionSale,
  CashSessionSummary,
  RealtimeEvent,
} from '@restmai/shared';
import { DEMO_TENANT, productId, tableId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  CASHIER,
  KITCHEN,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let waiterToken: string;
let cashierToken: string;
let kitchenToken: string;
let orderId: string;
let orderTotalCents: number;
let cardPaymentId: string;

interface AreaDto {
  tables: Array<{ name: string; status: string }>;
}

interface PaymentResultDto {
  bill: BillSummary;
  closed: boolean;
}

function recordEvents(): { events: RealtimeEvent[]; detach: () => void } {
  const events: RealtimeEvent[] = [];
  const detach = context.realtime.add({
    socket: {
      readyState: 1,
      send: (data: string) => {
        events.push(JSON.parse(data) as RealtimeEvent);
      },
    },
    tenantId: DEMO_TENANT.id,
    userId: 'test-socket',
  });
  return { events, detach };
}

async function getTables(token: string) {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/tables',
    headers: bearer(token),
  });
  expect(response.statusCode).toBe(200);
  return (response.json() as AreaDto[]).flatMap((area) => area.tables);
}

async function pay(payload: {
  method: 'cash' | 'card' | 'transfer' | 'qr' | 'other';
  amountCents: number;
  tipCents?: number;
}) {
  return context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/payments`,
    headers: bearer(cashierToken),
    payload,
  });
}

beforeAll(async () => {
  context = createTestContext();
  waiterToken = await loginAs(context.app, WAITER);
  cashierToken = await loginAs(context.app, CASHIER);
  kitchenToken = await loginAs(context.app, KITCHEN);

  const open = await context.app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: bearer(waiterToken),
    payload: { tableId: tableId(0), guestCount: 2 },
  });
  expect(open.statusCode).toBe(201);
  orderId = (open.json() as { id: string }).id;

  for (const payload of [
    { productId: productId(0), quantity: 2 },
    { productId: productId(16), quantity: 1 },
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

  const billResponse = await context.app.inject({
    method: 'GET',
    url: `/api/orders/${orderId}/bill`,
    headers: bearer(cashierToken),
  });
  orderTotalCents = (billResponse.json() as BillSummary).totalCents;
  expect(orderTotalCents).toBeGreaterThan(0);
});

afterAll(async () => {
  await context.close();
});

describe('caja y cobros', () => {
  it('cobra solo con una sesión de caja abierta', async () => {
    const waiterPay = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: bearer(waiterToken),
      payload: { method: 'cash', amountCents: 1000 },
    });
    expect(waiterPay.statusCode).toBe(409);
    expect(waiterPay.json()).toMatchObject({ error: { code: 'CASH_SESSION_CLOSED' } });

    const cashierPay = await pay({ method: 'cash', amountCents: 1000 });
    expect(cashierPay.statusCode).toBe(409);
    expect(cashierPay.json()).toMatchObject({ error: { code: 'CASH_SESSION_CLOSED' } });

    // El mozo puede ver la cuenta y consultar la caja.
    const bill = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(waiterToken),
    });
    expect(bill.statusCode).toBe(200);
    const cash = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(waiterToken),
    });
    expect(cash.statusCode).toBe(200);
    expect(cash.json()).toBeNull();
  });

  it('abre la caja una sola vez por local', async () => {
    const open = await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 50000 },
    });
    expect(open.statusCode).toBe(201);
    expect(open.json()).toMatchObject({
      status: 'open',
      openingCents: 50000,
      expectedCashCents: 50000,
    });

    const again = await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 1000 },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: 'CASH_SESSION_OPEN' } });

    const current = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(cashierToken),
    });
    expect(current.json()).toMatchObject({ openingCents: 50000 });
  });

  it('no permite pagar más que lo que falta y cobra en dos métodos', async () => {
    const { events, detach } = recordEvents();

    const overpay = await pay({ method: 'cash', amountCents: orderTotalCents + 1 });
    expect(overpay.statusCode).toBe(400);
    expect(overpay.json()).toMatchObject({ error: { code: 'PAYMENT_EXCEEDS_DUE' } });

    const cash = await pay({ method: 'cash', amountCents: 10000, tipCents: 1000 });
    expect(cash.statusCode).toBe(200);
    const cashResult = cash.json() as PaymentResultDto;
    expect(cashResult.closed).toBe(false);
    expect(cashResult.bill).toMatchObject({
      totalCents: orderTotalCents,
      paidCents: 10000,
      tipCents: 1000,
      dueCents: orderTotalCents - 10000,
    });

    const card = await pay({ method: 'card', amountCents: orderTotalCents - 10000 });
    expect(card.statusCode).toBe(200);
    const cardResult = card.json() as PaymentResultDto;
    expect(cardResult.closed).toBe(true);
    expect(cardResult.bill.dueCents).toBe(0);
    expect(cardResult.bill.payments).toHaveLength(2);
    cardPaymentId = cardResult.bill.payments[1]!.id;

    const order = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    expect(order.json()).toMatchObject({ status: 'closed' });
    expect((await getTables(waiterToken)).find((table) => table.name === 'Mesa 1')?.status).toBe(
      'free',
    );

    expect(events.some((event) => event.type === 'order.updated')).toBe(true);
    expect(events.some((event) => event.type === 'cash.updated')).toBe(true);
    detach();
  });

  it('deshace un cobro mal cargado y bloquea cancelar una mesa con pagos', async () => {
    const remove = await context.app.inject({
      method: 'DELETE',
      url: `/api/orders/${orderId}/payments/${cardPaymentId}`,
      headers: bearer(cashierToken),
    });
    expect(remove.statusCode).toBe(200);
    expect(remove.json()).toMatchObject({
      orderStatus: 'open',
      dueCents: orderTotalCents - 10000,
    });

    const cancel = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/cancel`,
      headers: bearer(waiterToken),
    });
    expect(cancel.statusCode).toBe(409);
    expect(cancel.json()).toMatchObject({ error: { code: 'ORDER_HAS_PAYMENTS' } });

    const card = await pay({ method: 'card', amountCents: orderTotalCents - 10000 });
    expect((card.json() as PaymentResultDto).closed).toBe(true);
  });

  it('cierra la caja con arqueo y diferencia', async () => {
    // Apertura 50.000 + efectivo 10.000 + propina en efectivo 1.000 = 61.000.
    const close = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload: { countedCents: 61500, notes: 'Faltan $5 por un vuelto' },
    });
    expect(close.statusCode).toBe(200);
    const session = close.json() as CashSessionSummary;
    expect(session).toMatchObject({
      status: 'closed',
      openingCents: 50000,
      cashSalesCents: 10000,
      cardSalesCents: orderTotalCents - 10000,
      totalSalesCents: orderTotalCents,
      cashTipsCents: 1000,
      expectedCashCents: 61000,
      countedCents: 61500,
      differenceCents: 500,
    });

    const current = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(cashierToken),
    });
    expect(current.json()).toBeNull();

    const sessions = await context.app.inject({
      method: 'GET',
      url: '/api/cash/sessions',
      headers: bearer(cashierToken),
    });
    expect((sessions.json() as CashSessionSummary[])[0]).toMatchObject({ id: session.id });

    const closeAgain = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload: { countedCents: 0 },
    });
    expect(closeAgain.statusCode).toBe(409);
  });

  it('lista las ventas del turno con mesa, hora y medios de pago', async () => {
    const sessions = await context.app.inject({
      method: 'GET',
      url: '/api/cash/sessions',
      headers: bearer(cashierToken),
    });
    const sessionId = (sessions.json() as CashSessionSummary[])[0]!.id;

    const response = await context.app.inject({
      method: 'GET',
      url: `/api/cash/sessions/${sessionId}/sales`,
      headers: bearer(cashierToken),
    });
    expect(response.statusCode).toBe(200);
    const sales = response.json() as CashSessionSale[];
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({
      tableName: 'Mesa 1',
      paidCents: orderTotalCents,
      tipCents: 1000,
    });
    expect(sales[0]!.methods.sort()).toEqual(['card', 'cash']);
    expect(sales[0]!.payments).toHaveLength(2);
    expect(sales[0]!.paidAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const waiterRead = await context.app.inject({
      method: 'GET',
      url: `/api/cash/sessions/${sessionId}/sales`,
      headers: bearer(waiterToken),
    });
    expect(waiterRead.statusCode).toBe(200);

    const kitchenRead = await context.app.inject({
      method: 'GET',
      url: `/api/cash/sessions/${sessionId}/sales`,
      headers: bearer(kitchenToken),
    });
    expect(kitchenRead.statusCode).toBe(403);

    const missing = await context.app.inject({
      method: 'GET',
      url: '/api/cash/sessions/00000000-0000-4000-8000-000000000099/sales',
      headers: bearer(cashierToken),
    });
    expect(missing.statusCode).toBe(404);
  });

  it('marca la mesa cuando el mozo pide la cuenta', async () => {
    const open = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(1), guestCount: 2 },
    });
    const secondOrderId = (open.json() as { id: string }).id;

    const request = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${secondOrderId}/request-bill`,
      headers: bearer(waiterToken),
    });
    expect(request.statusCode).toBe(200);
    expect((await getTables(waiterToken)).find((table) => table.name === 'Mesa 2')?.status).toBe(
      'bill_requested',
    );

    const cancel = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${secondOrderId}/cancel`,
      headers: bearer(waiterToken),
    });
    expect(cancel.statusCode).toBe(204);
    expect((await getTables(waiterToken)).find((table) => table.name === 'Mesa 2')?.status).toBe(
      'free',
    );
  });
});
