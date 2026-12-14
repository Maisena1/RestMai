import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
let waiterToken: string;
let managerToken: string;
let kitchenToken: string;
let cashierToken: string;
let orderId: string;
let milanesaItemId: string;

interface TableDto {
  id: string;
  name: string;
  status: string;
  seats: number;
  openOrder: {
    id: string;
    itemCount: number;
    pendingItemCount: number;
    totalCents: number;
    guestCount: number;
  } | null;
}

interface AreaDto {
  id: string;
  name: string;
  tables: TableDto[];
}

interface ItemDto {
  id: string;
  orderId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  station: string;
  status: string;
  ticketId: string | null;
  notes: string | null;
  modifiers: Array<{ name: string; priceCents: number }>;
}

interface OrderDto {
  id: string;
  tableId: string;
  tableName: string;
  status: string;
  itemCount: number;
  totalCents: number;
  items: ItemDto[];
  tickets: Array<{ id: string; station: string; number: number; items: ItemDto[] }>;
}

async function getTables(): Promise<AreaDto[]> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/tables',
    headers: bearer(waiterToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as AreaDto[];
}

async function findTable(name: string): Promise<TableDto> {
  const areas = await getTables();
  const table = areas.flatMap((area) => area.tables).find((item) => item.name === name);
  expect(table).toBeDefined();
  return table!;
}

async function addItem(
  payload: Record<string, unknown>,
): Promise<{ statusCode: number; order?: OrderDto }> {
  const response = await context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/items`,
    headers: bearer(waiterToken),
    payload,
  });
  return {
    statusCode: response.statusCode,
    order: response.statusCode < 300 ? (response.json() as OrderDto) : undefined,
  };
}

beforeAll(async () => {
  context = createTestContext();
  waiterToken = await loginAs(context.app, WAITER);
  managerToken = await loginAs(context.app, MANAGER);
  kitchenToken = await loginAs(context.app, KITCHEN);
  cashierToken = await loginAs(context.app, CASHIER);
});

afterAll(async () => {
  await context.close();
});

describe('salón y pedidos', () => {
  it('lista áreas y mesas libres', async () => {
    const areas = await getTables();
    expect(areas).toHaveLength(2);
    expect(areas.map((area) => area.name)).toEqual(['Salón principal', 'Terraza']);
    expect(areas.flatMap((area) => area.tables)).toHaveLength(10);
    expect(areas.every((area) => area.tables.every((table) => table.status === 'free'))).toBe(true);
  });

  it('abre la mesa 7, carga 4 ítems con modificadores y los envía por estación', async () => {
    const openResponse = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(6), guestCount: 4 },
    });
    expect(openResponse.statusCode).toBe(201);
    const order = openResponse.json() as OrderDto;
    orderId = order.id;
    expect(order.tableName).toBe('Mesa 7');
    expect(order.status).toBe('open');

    const table = await findTable('Mesa 7');
    expect(table.status).toBe('occupied');
    expect(table.openOrder?.id).toBe(order.id);

    // Ítem con modificadores: milanesa + punto de cocción + huevo frito.
    const milanesa = await addItem({
      productId: productId(4),
      quantity: 1,
      modifierIds: ['6d0f0000-0000-4000-8000-000000000001', '6d0f0000-0000-4000-8000-000000000007'],
    });
    expect(milanesa.statusCode).toBe(200);
    const milanesaItem = milanesa.order!.items[0]!;
    milanesaItemId = milanesaItem.id;
    expect(milanesaItem.unitPriceCents).toBe(1650000 + 150000);
    expect(milanesaItem.modifiers.map((modifier) => modifier.name)).toEqual([
      'Jugoso',
      'Huevo frito',
    ]);
    expect(milanesaItem.status).toBe('pending');
    expect(milanesaItem.ticketId).toBeNull();

    expect(
      (await addItem({ productId: productId(0), quantity: 2, notes: 'Sin sal' })).statusCode,
    ).toBe(200);
    expect((await addItem({ productId: productId(16), quantity: 1 })).statusCode).toBe(200);
    expect((await addItem({ productId: productId(19), quantity: 1 })).statusCode).toBe(200);

    const sendResponse = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/send`,
      headers: bearer(waiterToken),
    });
    expect(sendResponse.statusCode).toBe(200);
    const sent = sendResponse.json() as OrderDto;

    expect(sent.itemCount).toBe(5);
    expect(sent.totalCents).toBe(4210000);
    expect(sent.tickets).toHaveLength(2);

    const byStation = new Map(sent.tickets.map((ticket) => [ticket.station, ticket]));
    expect(byStation.get('kitchen')?.items.map((item) => item.productName)).toEqual([
      'Milanesa napolitana',
      'Empanadas de carne (3 unidades)',
    ]);
    expect(byStation.get('bar')?.items.map((item) => item.productName)).toEqual([
      'Agua mineral 500 ml',
      'IPA artesanal (pinta)',
    ]);
    expect(sent.items.every((item) => item.status === 'new' && item.ticketId !== null)).toBe(true);

    const tableAfterSend = await findTable('Mesa 7');
    expect(tableAfterSend.openOrder).toMatchObject({
      itemCount: 5,
      pendingItemCount: 0,
      totalCents: 4210000,
      guestCount: 4,
    });
  });

  it('no permite abrir una mesa que ya tiene pedido', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(6), guestCount: 2 },
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'TABLE_OCCUPIED' } });
  });

  it('valida las reglas de los modificadores', async () => {
    const missingRequired = await addItem({
      productId: productId(4),
      quantity: 1,
      modifierIds: [],
    });
    expect(missingRequired.statusCode).toBe(400);
    expect(missingRequired.order).toBeUndefined();

    // El grupo "Punto de cocción" admite una sola opción.
    const tooMany = await addItem({
      productId: productId(4),
      quantity: 1,
      modifierIds: ['6d0f0000-0000-4000-8000-000000000001', '6d0f0000-0000-4000-8000-000000000002'],
    });
    expect(tooMany.statusCode).toBe(400);

    const unknown = await addItem({
      productId: productId(0),
      quantity: 1,
      modifierIds: ['00000000-0000-4000-8000-000000000000'],
    });
    expect(unknown.statusCode).toBe(400);

    const duplicated = await addItem({
      productId: productId(4),
      quantity: 1,
      modifierIds: ['6d0f0000-0000-4000-8000-000000000001', '6d0f0000-0000-4000-8000-000000000001'],
    });
    expect(duplicated.statusCode).toBe(400);
  });

  it('no deja editar ni borrar ítems ya enviados', async () => {
    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/orders/${orderId}/items/${milanesaItemId}`,
      headers: bearer(waiterToken),
      payload: { quantity: 3 },
    });
    expect(update.statusCode).toBe(409);
    expect(update.json()).toMatchObject({ error: { code: 'ITEM_NOT_EDITABLE' } });

    const remove = await context.app.inject({
      method: 'DELETE',
      url: `/api/orders/${orderId}/items/${milanesaItemId}`,
      headers: bearer(waiterToken),
    });
    expect(remove.statusCode).toBe(409);
  });

  it('mantiene el precio del snapshot cuando cambia el producto', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(0), guestCount: 2 },
    });
    const order = create.json() as OrderDto;

    const add = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${order.id}/items`,
      headers: bearer(waiterToken),
      payload: { productId: productId(10), quantity: 1 },
    });
    expect(add.statusCode).toBe(200);
    const original = (add.json() as OrderDto).items[0]!;

    const priceChange = await context.app.inject({
      method: 'PATCH',
      url: `/api/products/${productId(10)}`,
      headers: bearer(managerToken),
      payload: { priceCents: 9990000 },
    });
    expect(priceChange.statusCode).toBe(200);

    const read = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${order.id}`,
      headers: bearer(waiterToken),
    });
    expect((read.json() as OrderDto).items[0]?.unitPriceCents).toBe(original.unitPriceCents);

    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/orders/${order.id}/items/${original.id}`,
      headers: bearer(waiterToken),
      payload: { quantity: 3, notes: 'Bien caliente' },
    });
    expect(update.statusCode).toBe(200);
    const updated = update.json() as OrderDto;
    expect(updated.items[0]).toMatchObject({
      quantity: 3,
      notes: 'Bien caliente',
      totalCents: original.unitPriceCents * 3,
    });

    const remove = await context.app.inject({
      method: 'DELETE',
      url: `/api/orders/${order.id}/items/${original.id}`,
      headers: bearer(waiterToken),
    });
    expect(remove.statusCode).toBe(200);
    expect((remove.json() as OrderDto).items).toHaveLength(0);
  });

  it('mueve un pedido a otra mesa libre', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(1), guestCount: 2 },
    });
    const order = create.json() as OrderDto;

    const move = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${order.id}/move`,
      headers: bearer(waiterToken),
      payload: { tableId: tableId(2) },
    });
    expect(move.statusCode).toBe(200);
    expect((move.json() as OrderDto).tableName).toBe('Mesa 3');

    expect((await findTable('Mesa 2')).status).toBe('free');
    expect((await findTable('Mesa 3')).status).toBe('occupied');

    const occupied = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${order.id}/move`,
      headers: bearer(waiterToken),
      payload: { tableId: tableId(6) },
    });
    expect(occupied.statusCode).toBe(409);
  });

  it('une dos pedidos y libera la mesa de origen', async () => {
    const targetCreate = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(3) },
    });
    const target = targetCreate.json() as OrderDto;
    const sourceCreate = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(4) },
    });
    const source = sourceCreate.json() as OrderDto;

    for (const [order, product] of [
      [target, productId(0)],
      [source, productId(1)],
      [source, productId(2)],
    ] as const) {
      const response = await context.app.inject({
        method: 'POST',
        url: `/api/orders/${order.id}/items`,
        headers: bearer(waiterToken),
        payload: { productId: product, quantity: 1 },
      });
      expect(response.statusCode).toBe(200);
    }

    const merge = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${target.id}/merge`,
      headers: bearer(waiterToken),
      payload: { sourceOrderId: source.id },
    });
    expect(merge.statusCode).toBe(200);
    const merged = merge.json() as OrderDto;
    expect(merged.items).toHaveLength(3);
    expect(merged.items.every((item) => item.orderId === target.id)).toBe(true);

    expect((await findTable('Mesa 5')).status).toBe('free');
    expect((await findTable('Mesa 4')).status).toBe('occupied');
    const sourceRead = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${source.id}`,
      headers: bearer(waiterToken),
    });
    expect((sourceRead.json() as OrderDto).status).toBe('merged');
  });

  it('cancela un pedido y libera la mesa', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(5) },
    });
    const order = create.json() as OrderDto;
    await context.app.inject({
      method: 'POST',
      url: `/api/orders/${order.id}/items`,
      headers: bearer(waiterToken),
      payload: { productId: productId(0), quantity: 1 },
    });

    const cancel = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${order.id}/cancel`,
      headers: bearer(waiterToken),
    });
    expect(cancel.statusCode).toBe(204);
    expect((await findTable('Mesa 6')).status).toBe('free');

    const read = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${order.id}`,
      headers: bearer(waiterToken),
    });
    const cancelled = read.json() as OrderDto;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.itemCount).toBe(0);
    expect(cancelled.totalCents).toBe(0);
  });

  it('sugiere los productos más pedidos', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/orders/frequent-products?limit=5',
      headers: bearer(waiterToken),
    });
    expect(response.statusCode).toBe(200);
    const frequent = response.json() as Array<{
      productId: string;
      name: string;
      quantity: number;
    }>;
    expect(frequent.length).toBeGreaterThan(0);
    expect(frequent.some((item) => item.productId === productId(4))).toBe(true);
    expect(frequent.every((item) => item.quantity > 0)).toBe(true);
  });

  it('respeta los permisos de cada rol', async () => {
    const cashierRead = await context.app.inject({
      method: 'GET',
      url: '/api/tables',
      headers: bearer(cashierToken),
    });
    expect(cashierRead.statusCode).toBe(200);

    const cashierWrite = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(cashierToken),
      payload: { tableId: tableId(7) },
    });
    expect(cashierWrite.statusCode).toBe(403);

    const kitchenRead = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(kitchenToken),
    });
    expect(kitchenRead.statusCode).toBe(200);

    const kitchenWrite = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/send`,
      headers: bearer(kitchenToken),
    });
    expect(kitchenWrite.statusCode).toBe(403);
  });
});
