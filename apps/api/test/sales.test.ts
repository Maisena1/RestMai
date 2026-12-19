import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  BillSummary,
  CashSessionSale,
  CashSessionSummary,
  DashboardSummary,
  Ingredient,
  StockMovement,
} from '@restmai/shared';
import { productId, tableId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  CASHIER,
  MANAGER,
  OWNER,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let ownerToken: string;
let managerToken: string;
let waiterToken: string;
let cashierToken: string;
let ingredientId: string;

interface AreaDto {
  tables: Array<{ id: string; status: string }>;
}

interface PaymentResultDto {
  bill: BillSummary;
  closed: boolean;
}

async function closeCash(countedCents: number): Promise<CashSessionSummary> {
  const response = await context.app.inject({
    method: 'POST',
    url: '/api/cash/close',
    headers: bearer(ownerToken),
    payload: { countedCents },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as CashSessionSummary;
}

async function getBill(orderId: string): Promise<BillSummary> {
  const response = await context.app.inject({
    method: 'GET',
    url: `/api/orders/${orderId}/bill`,
    headers: bearer(ownerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as BillSummary;
}

async function openOrder(tableIndex: number): Promise<string> {
  const response = await context.app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: bearer(waiterToken),
    payload: { tableId: tableId(tableIndex), guestCount: 2 },
  });
  expect(response.statusCode).toBe(201);
  return (response.json() as { id: string }).id;
}

async function addItem(orderId: string, quantity: number): Promise<void> {
  const response = await context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/items`,
    headers: bearer(waiterToken),
    payload: { productId: productId(0), quantity },
  });
  expect(response.statusCode).toBe(200);
}

async function payCash(
  orderId: string,
  amountCents?: number,
  tipCents = 0,
): Promise<PaymentResultDto> {
  const bill = await getBill(orderId);
  const response = await context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/payments`,
    headers: bearer(cashierToken),
    payload: { method: 'cash', amountCents: amountCents ?? bill.dueCents, tipCents },
  });
  expect(response.statusCode).toBe(200);
  return response.json() as PaymentResultDto;
}

async function sell(tableIndex: number, quantity = 1) {
  const orderId = await openOrder(tableIndex);
  await addItem(orderId, quantity);
  const result = await payCash(orderId);
  expect(result.closed).toBe(true);
  return orderId;
}

async function deleteSale(orderId: string, token: string) {
  return context.app.inject({
    method: 'DELETE',
    url: `/api/orders/${orderId}`,
    headers: bearer(token),
  });
}

async function sessionSales(sessionId: string): Promise<CashSessionSale[]> {
  const response = await context.app.inject({
    method: 'GET',
    url: `/api/cash/sessions/${sessionId}/sales`,
    headers: bearer(ownerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as CashSessionSale[];
}

async function currentCash(): Promise<CashSessionSummary | null> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/cash/current',
    headers: bearer(ownerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as CashSessionSummary | null;
}

async function listCashSessions(): Promise<CashSessionSummary[]> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/cash/sessions?limit=10',
    headers: bearer(ownerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as CashSessionSummary[];
}

async function getDashboard(): Promise<DashboardSummary> {
  const from = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const to = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const response = await context.app.inject({
    method: 'GET',
    url: `/api/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&tzOffsetMinutes=0`,
    headers: bearer(managerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as DashboardSummary;
}

async function stockQty(): Promise<number> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/ingredients',
    headers: bearer(managerToken),
  });
  expect(response.statusCode).toBe(200);
  const list = response.json() as Ingredient[];
  return list.find((item) => item.id === ingredientId)?.stockQty ?? -1;
}

async function listStockMovements(): Promise<StockMovement[]> {
  const response = await context.app.inject({
    method: 'GET',
    url: `/api/ingredients/${ingredientId}/movements`,
    headers: bearer(managerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as StockMovement[];
}

async function tableStatus(tableIndex: number): Promise<string | undefined> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/tables',
    headers: bearer(ownerToken),
  });
  expect(response.statusCode).toBe(200);
  const areas = response.json() as AreaDto[];
  return areas.flatMap((area) => area.tables).find((table) => table.id === tableId(tableIndex))
    ?.status;
}

beforeAll(async () => {
  context = createTestContext();
  ownerToken = await loginAs(context.app, OWNER);
  managerToken = await loginAs(context.app, MANAGER);
  waiterToken = await loginAs(context.app, WAITER);
  cashierToken = await loginAs(context.app, CASHIER);

  const ingredient = await context.app.inject({
    method: 'POST',
    url: '/api/ingredients',
    headers: bearer(managerToken),
    payload: { name: 'Carne de prueba', unit: 'g', minQty: 0 },
  });
  expect(ingredient.statusCode).toBe(201);
  ingredientId = (ingredient.json() as Ingredient).id;

  const purchase = await context.app.inject({
    method: 'POST',
    url: `/api/ingredients/${ingredientId}/movements`,
    headers: bearer(managerToken),
    payload: { kind: 'purchase', quantity: 1000 },
  });
  expect(purchase.statusCode).toBe(201);

  const recipe = await context.app.inject({
    method: 'PUT',
    url: `/api/products/${productId(0)}/recipe`,
    headers: bearer(managerToken),
    payload: { items: [{ ingredientId, quantity: 100 }] },
  });
  expect(recipe.statusCode).toBe(200);
});

afterAll(async () => {
  await context.close();
});

describe('borrar ventas', () => {
  it('borra una venta cobrada, devuelve stock y la saca de caja y dashboard', async () => {
    const orderId = await sell(0, 2);
    const bill = await getBill(orderId);
    const session = await currentCash();
    expect(session).toMatchObject({
      openingCents: 0,
      totalSalesCents: bill.totalCents,
      expectedCashCents: bill.totalCents,
    });
    const sessionId = session!.id;

    expect(await stockQty()).toBe(800); // 1000 - 2 × 100 g
    expect(await sessionSales(sessionId)).toHaveLength(1);
    expect((await getDashboard()).topProducts[0]?.name).toBe('Empanadas de carne (3 unidades)');

    const removed = await deleteSale(orderId, ownerToken);
    expect(removed.statusCode).toBe(204);

    const missing = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(ownerToken),
    });
    expect(missing.statusCode).toBe(404);

    expect(await sessionSales(sessionId)).toEqual([]);
    const cash = await currentCash();
    expect(cash).toMatchObject({
      openingCents: 0,
      paymentsCount: 0,
      totalSalesCents: 0,
      expectedCashCents: 0,
    });

    const dashboard = await getDashboard();
    expect(dashboard).toMatchObject({
      salesCents: 0,
      paymentsCount: 0,
      ticketsCount: 0,
      topProducts: [],
    });
    expect(dashboard.salesByMethod).toEqual([]);

    expect(await stockQty()).toBe(1000);
    const movements = await listStockMovements();
    expect(movements.some((movement) => movement.kind === 'sale')).toBe(false);
    expect(await tableStatus(0)).toBe('free');
  });

  it('solo dueño y encargado pueden borrar ventas', async () => {
    const orderId = await sell(1);

    const waiter = await deleteSale(orderId, waiterToken);
    expect(waiter.statusCode).toBe(403);

    const cashier = await deleteSale(orderId, cashierToken);
    expect(cashier.statusCode).toBe(403);

    const stillThere = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(ownerToken),
    });
    expect(stillThere.statusCode).toBe(200);

    const manager = await deleteSale(orderId, managerToken);
    expect(manager.statusCode).toBe(204);
    expect(await stockQty()).toBe(1000);

    const gone = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(ownerToken),
    });
    expect(gone.statusCode).toBe(404);
  });

  it('no borra pedidos abiertos ni pedidos inexistentes', async () => {
    const orderId = await openOrder(2);
    await addItem(orderId, 1);

    const open = await deleteSale(orderId, ownerToken);
    expect(open.statusCode).toBe(409);
    expect(open.json()).toMatchObject({ error: { code: 'ORDER_NOT_PAID' } });

    const cancel = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/cancel`,
      headers: bearer(waiterToken),
    });
    expect(cancel.statusCode).toBe(204);

    const unknown = await deleteSale(randomUUID(), ownerToken);
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: 'ORDER_NOT_FOUND' } });
  });

  it('recalcula el arqueo de un turno cerrado al borrar una venta', async () => {
    // Cierra el turno abierto que quedó de las pruebas anteriores, sin ventas.
    const first = await closeCash(0);
    expect(first).toMatchObject({
      openingCents: 0,
      totalSalesCents: 0,
      expectedCashCents: 0,
    });

    const orderId = await sell(3);
    const session = await currentCash();
    expect(session).not.toBeNull();
    const sessionId = session!.id;
    const bill = await getBill(orderId);
    const counted = bill.totalCents;
    const closed = await closeCash(counted);
    expect(closed).toMatchObject({
      openingCents: 0,
      totalSalesCents: bill.totalCents,
      expectedCashCents: counted,
      countedCents: counted,
      differenceCents: 0,
    });

    const removed = await deleteSale(orderId, ownerToken);
    expect(removed.statusCode).toBe(204);

    const history = await listCashSessions();
    const updated = history.find((item) => item.id === sessionId);
    expect(updated).toMatchObject({
      status: 'closed',
      openingCents: 0,
      paymentsCount: 0,
      totalSalesCents: 0,
      expectedCashCents: 0,
      countedCents: counted,
      differenceCents: counted,
    });
    expect(await sessionSales(sessionId)).toEqual([]);
    expect(await stockQty()).toBe(1000);
    expect((await getDashboard()).salesCents).toBe(0);
  });

  it('recalcula todos los turnos cerrados si la venta se pagó en más de uno', async () => {
    const orderId = await openOrder(4);
    await addItem(orderId, 1);

    const partial = await payCash(orderId, 300000);
    expect(partial.closed).toBe(false);
    const first = await closeCash(300000);
    expect(first).toMatchObject({ openingCents: 0, status: 'closed' });

    const rest = await payCash(orderId, 390000);
    expect(rest.closed).toBe(true);
    const second = await closeCash(390000);
    expect(second).toMatchObject({ openingCents: 0, status: 'closed' });

    const removed = await deleteSale(orderId, ownerToken);
    expect(removed.statusCode).toBe(204);

    const history = await listCashSessions();
    expect(history.find((item) => item.id === first.id)).toMatchObject({
      openingCents: 0,
      totalSalesCents: 0,
      expectedCashCents: 0,
      countedCents: 300000,
      differenceCents: 300000,
    });
    expect(history.find((item) => item.id === second.id)).toMatchObject({
      openingCents: 0,
      totalSalesCents: 0,
      expectedCashCents: 0,
      countedCents: 390000,
      differenceCents: 390000,
    });
    expect(await stockQty()).toBe(1000);
    expect((await getDashboard()).salesCents).toBe(0);
  });
});
