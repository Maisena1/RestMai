import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BillSummary, Order } from '@restmai/shared';
import { productId, tableId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  CASHIER,
  MANAGER,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let managerToken: string;
let waiterToken: string;
let cashierToken: string;

async function openOrder(tableIndex: number): Promise<string> {
  const response = await context.app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: bearer(waiterToken),
    payload: { tableId: tableId(tableIndex), guestCount: 2 },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as Order).id;
}

async function addItem(orderId: string, quantity = 1): Promise<Order> {
  const response = await context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/items`,
    headers: bearer(waiterToken),
    payload: { productId: productId(0), quantity },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as Order;
}

async function confirm(orderId: string) {
  return context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/confirm`,
    headers: bearer(waiterToken),
  });
}

beforeAll(async () => {
  context = createTestContext();
  managerToken = await loginAs(context.app, MANAGER);
  waiterToken = await loginAs(context.app, WAITER);
  cashierToken = await loginAs(context.app, CASHIER);
});

afterAll(async () => {
  await context.close();
});

describe('confirmar pedido', () => {
  it('en modo Lite marca los ítems servidos sin crear comandas', async () => {
    const mode = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { serviceMode: 'lite' },
    });
    expect(mode.statusCode).toBe(200);

    const orderId = await openOrder(0);
    await addItem(orderId, 2);

    const response = await confirm(orderId);
    expect(response.statusCode).toBe(200);
    const order = response.json() as Order;
    expect(order.tickets).toHaveLength(0);
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({ quantity: 2, status: 'delivered' });
    expect(order.totalCents).toBeGreaterThan(0);

    // Repetir la confirmación sin ítems nuevos no duplica nada.
    const again = await confirm(orderId);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: 'NO_PENDING_ITEMS' } });

    // Se puede sumar otra ronda a la misma mesa.
    await addItem(orderId, 1);
    const secondRound = await confirm(orderId);
    expect(secondRound.statusCode).toBe(200);
    expect((secondRound.json() as Order).items).toHaveLength(2);

    // Cobrar la mesa la cierra igual que en modo Completo.
    await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 0 },
    });
    const bill = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(cashierToken),
    });
    const summary = bill.json() as BillSummary;
    expect(summary.locationName).toBeTruthy();
    const payment = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: bearer(cashierToken),
      payload: { method: 'cash', amountCents: summary.dueCents },
    });
    expect((payment.json() as { closed: boolean }).closed).toBe(true);
  });

  it('en modo Completo crea las comandas por estación', async () => {
    await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { serviceMode: 'full' },
    });

    const orderId = await openOrder(1);
    await addItem(orderId, 1);

    const response = await confirm(orderId);
    expect(response.statusCode).toBe(200);
    const order = response.json() as Order;
    expect(order.tickets.length).toBeGreaterThan(0);
    expect(order.items.every((item) => item.ticketId !== null)).toBe(true);
    expect(order.items[0]!.status).toBe('new');
  });
});
