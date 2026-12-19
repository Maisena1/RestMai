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
  it('no permite cerrar una caja que no está abierta y ya no hay alta manual', async () => {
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

    const open = await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 50000 },
    });
    expect(open.statusCode).toBe(404);

    const close = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload: { countedCents: 0 },
    });
    expect(close.statusCode).toBe(409);
    expect(close.json()).toMatchObject({ error: { code: 'CASH_SESSION_CLOSED' } });
  });

  it('abre la caja automáticamente con el primer cobro, sin fondo inicial', async () => {
    const { events, detach } = recordEvents();

    const overpay = await pay({ method: 'cash', amountCents: orderTotalCents + 1 });
    expect(overpay.statusCode).toBe(400);
    expect(overpay.json()).toMatchObject({ error: { code: 'PAYMENT_EXCEEDS_DUE' } });

    // Un pago rechazado no abre la caja.
    const beforePay = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(cashierToken),
    });
    expect(beforePay.json()).toBeNull();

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

    const opened = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(cashierToken),
    });
    expect(opened.statusCode).toBe(200);
    const session = opened.json() as CashSessionSummary;
    expect(session).toMatchObject({
      status: 'open',
      openingCents: 0,
      paymentsCount: 1,
      cashSalesCents: 10000,
      cashTipsCents: 1000,
      totalSalesCents: 10000,
      expectedCashCents: 11000,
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

    // El segundo cobro reutiliza el mismo turno abierto.
    const sameSession = await context.app.inject({
      method: 'GET',
      url: '/api/cash/current',
      headers: bearer(cashierToken),
    });
    expect(sameSession.json()).toMatchObject({
      id: session.id,
      paymentsCount: 2,
      totalSalesCents: orderTotalCents,
      expectedCashCents: 11000,
    });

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
    // Sin fondo inicial: efectivo 10.000 + propina en efectivo 1.000 = 11.000.
    const close = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload: { countedCents: 11500, notes: 'Faltan $5 por un vuelto' },
    });
    expect(close.statusCode).toBe(200);
    const session = close.json() as CashSessionSummary;
    expect(session).toMatchObject({
      status: 'closed',
      openingCents: 0,
      cashSalesCents: 10000,
      cardSalesCents: orderTotalCents - 10000,
      totalSalesCents: orderTotalCents,
      cashTipsCents: 1000,
      expectedCashCents: 11000,
      countedCents: 11500,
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
