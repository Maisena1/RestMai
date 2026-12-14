import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BillSummary, DashboardSummary, Ingredient, Order } from '@restmai/shared';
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

let context: TestContext;
let managerToken: string;
let waiterToken: string;
let cashierToken: string;
let kitchenToken: string;
let orderId: string;
let ticketId: string;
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
  managerToken = await loginAs(context.app, MANAGER);
  waiterToken = await loginAs(context.app, WAITER);
  cashierToken = await loginAs(context.app, CASHIER);
  kitchenToken = await loginAs(context.app, KITCHEN);

  const ingredient = await context.app.inject({
    method: 'POST',
    url: '/api/ingredients',
    headers: bearer(managerToken),
    payload: { name: 'Carne', unit: 'g', minQty: 100 },
  });
  const carneId = (ingredient.json() as Ingredient).id;
  await context.app.inject({
    method: 'POST',
    url: `/api/ingredients/${carneId}/movements`,
    headers: bearer(managerToken),
    payload: { kind: 'purchase', quantity: 50 },
  });

  const open = await context.app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: bearer(waiterToken),
    payload: { tableId: tableId(0), guestCount: 2 },
  });
  orderId = (open.json() as Order).id;

  for (const payload of [
    { productId: productId(0), quantity: 2 },
    { productId: productId(16), quantity: 1 },
  ]) {
    await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: bearer(waiterToken),
      payload,
    });
  }
  const send = await context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/send`,
    headers: bearer(waiterToken),
  });
  ticketId = (send.json() as Order).tickets[0]!.id;

  // La comanda lleva 40 minutos esperando: debe aparecer demorada.
  const fortyMinutesAgo = new Date(Date.now() - 40 * 60_000).toISOString();
  context.connection.sqlite
    .prepare('UPDATE tickets SET sent_at = ? WHERE id = ?')
    .run(fortyMinutesAgo, ticketId);
});

afterAll(async () => {
  await context.close();
});

describe('dashboard del dueño', () => {
  it('solo lo puede ver el dueño o un encargado', async () => {
    const waiter = await context.app.inject({
      method: 'GET',
      url: `/api/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: bearer(waiterToken),
    });
    expect(waiter.statusCode).toBe(403);

    const kitchen = await context.app.inject({
      method: 'GET',
      url: `/api/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      headers: bearer(kitchenToken),
    });
    expect(kitchen.statusCode).toBe(403);
  });

  it('muestra mesas ocupadas y demoradas antes de cobrar', async () => {
    const summary = await dashboard();
    expect(summary.occupiedTables).toBe(1);
    expect(summary.tablesCount).toBeGreaterThan(0);
    expect(summary.alerts.delayedTables).toContainEqual(
      expect.objectContaining({ name: 'Mesa 1', minutesLate: expect.any(Number) }),
    );
    expect(summary.alerts.delayedTables[0]!.minutesLate).toBeGreaterThanOrEqual(25);
    expect(summary.alerts.lowStock.map((item) => item.name)).toContain('Carne');
    expect(summary.salesCents).toBe(0);
  });

  it('coincide con los pagos y pedidos reales del día', async () => {
    await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 0 },
    });

    await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/start`,
      headers: bearer(kitchenToken),
    });
    await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${ticketId}/ready`,
      headers: bearer(kitchenToken),
    });

    const billResponse = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(cashierToken),
    });
    const bill = billResponse.json() as BillSummary;
    billTotalCents = bill.totalCents;

    const payment = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: bearer(cashierToken),
      payload: { method: 'cash', amountCents: bill.dueCents, tipCents: 500 },
    });
    expect((payment.json() as { closed: boolean }).closed).toBe(true);

    const close = await context.app.inject({
      method: 'POST',
      url: '/api/cash/close',
      headers: bearer(cashierToken),
      payload: { countedCents: billTotalCents + 500 + 500 },
    });
    expect(close.statusCode).toBe(200);

    const summary = await dashboard();
    expect(summary.salesCents).toBe(billTotalCents);
    expect(summary.tipsCents).toBe(500);
    expect(summary.paymentsCount).toBe(1);
    expect(summary.ticketsCount).toBe(1);
    expect(summary.averageTicketCents).toBe(billTotalCents);
    expect(summary.salesByMethod[0]).toMatchObject({ method: 'cash', amountCents: billTotalCents });
    expect(summary.salesByHour.reduce((total, value) => total + value, 0)).toBe(billTotalCents);
    expect(summary.topProducts[0]).toMatchObject({
      name: 'Empanadas de carne (3 unidades)',
      quantity: 2,
    });
    expect(summary.averageKitchenMinutes).toBeGreaterThanOrEqual(39);
    expect(summary.occupiedTables).toBe(0);
    expect(summary.alerts.delayedTables).toHaveLength(0);
    expect(summary.alerts.cashDifferences).toHaveLength(1);
    expect(summary.alerts.cashDifferences[0]!.differenceCents).toBe(500);
  });

  it('valida el rango de fechas', async () => {
    const invalid = await context.app.inject({
      method: 'GET',
      url: '/api/dashboard?from=ayer&to=hoy',
      headers: bearer(managerToken),
    });
    expect(invalid.statusCode).toBe(400);
  });
});
