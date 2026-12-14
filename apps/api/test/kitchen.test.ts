import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { KitchenBoard, KitchenTicket, RealtimeEvent } from '@restmai/shared';
import { DEMO_TENANT, productId, tableId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  CASHIER,
  KITCHEN,
  MANAGER,
  OWNER,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let waiterToken: string;
let kitchenToken: string;
let managerToken: string;
let cashierToken: string;
let ownerToken: string;
let orderId: string;
let kitchenTicketId: string;
let barTicketId: string;

const MILANESA_MODIFIERS = ['6d0f0000-0000-4000-8000-000000000001'];

interface AreaDto {
  tables: Array<{ name: string; status: string }>;
}

interface OrderDto {
  id: string;
  status: string;
  items: Array<{ productName: string; status: string }>;
  tickets: Array<{ id: string; station: string; number: number; status: string }>;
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

async function getTables(token: string, targetTable: string) {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/tables',
    headers: bearer(token),
  });
  expect(response.statusCode).toBe(200);
  return (response.json() as AreaDto[])
    .flatMap((area) => area.tables)
    .find((table) => table.name === targetTable);
}

beforeAll(async () => {
  context = createTestContext();
  waiterToken = await loginAs(context.app, WAITER);
  kitchenToken = await loginAs(context.app, KITCHEN);
  managerToken = await loginAs(context.app, MANAGER);
  cashierToken = await loginAs(context.app, CASHIER);
  ownerToken = await loginAs(context.app, OWNER);

  // Mesa 8: una comanda de cocina (milanesa) y una de barra (agua).
  const open = await context.app.inject({
    method: 'POST',
    url: '/api/orders',
    headers: bearer(waiterToken),
    payload: { tableId: tableId(7), guestCount: 3 },
  });
  expect(open.statusCode).toBe(201);
  orderId = (open.json() as OrderDto).id;

  for (const payload of [
    { productId: productId(4), quantity: 1, modifierIds: MILANESA_MODIFIERS },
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
  const sent = send.json() as OrderDto;
  kitchenTicketId = sent.tickets.find((ticket) => ticket.station === 'kitchen')!.id;
  barTicketId = sent.tickets.find((ticket) => ticket.station === 'bar')!.id;
});

afterAll(async () => {
  await context.close();
});

describe('pantalla de cocina en tiempo real', () => {
  it('muestra la comanda enviada en la estación que corresponde', async () => {
    const kitchen = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=kitchen',
      headers: bearer(kitchenToken),
    });
    expect(kitchen.statusCode).toBe(200);
    const board = kitchen.json() as KitchenBoard;
    expect(board.station).toBe('kitchen');
    const ticket = board.tickets.find((item) => item.id === kitchenTicketId);
    expect(ticket).toBeDefined();
    expect(ticket).toMatchObject({
      orderId,
      tableName: 'Mesa 8',
      station: 'kitchen',
      status: 'pending',
      guestCount: 3,
      targetMinutes: 15,
    });
    expect(ticket!.items.map((item) => item.productName)).toEqual(['Milanesa napolitana']);
    expect(ticket!.items[0]!.modifiers.map((modifier) => modifier.name)).toEqual(['Jugoso']);
    expect(ticket!.items.every((item) => item.status === 'new')).toBe(true);

    const bar = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=bar',
      headers: bearer(kitchenToken),
    });
    const barBoard = bar.json() as KitchenBoard;
    expect(barBoard.tickets.find((item) => item.id === barTicketId)?.items[0]).toMatchObject({
      productName: 'Agua mineral 500 ml',
      quantity: 2,
    });
  });

  it('respeta los permisos de cocina y de ajustes', async () => {
    const waiterBoard = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=kitchen',
      headers: bearer(waiterToken),
    });
    expect(waiterBoard.statusCode).toBe(403);

    const cashierStart = await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${kitchenTicketId}/start`,
      headers: bearer(cashierToken),
    });
    expect(cashierStart.statusCode).toBe(403);

    const ownerBoard = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=kitchen',
      headers: bearer(ownerToken),
    });
    expect(ownerBoard.statusCode).toBe(200);

    const waiterSettings = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(waiterToken),
      payload: { prepTargetMinutes: 20 },
    });
    expect(waiterSettings.statusCode).toBe(403);
  });

  it('pasa de nueva a en preparación y avisa al mozo cuando está lista', async () => {
    const { events, detach } = recordEvents();

    const start = await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${kitchenTicketId}/start`,
      headers: bearer(kitchenToken),
    });
    expect(start.statusCode).toBe(200);
    const started = start.json() as KitchenTicket;
    expect(started.status).toBe('in_progress');
    expect(started.items.every((item) => item.status === 'preparing')).toBe(true);
    expect(events.some((event) => event.type === 'kitchen.updated')).toBe(true);
    expect(
      events.some((event) => event.type === 'order.updated' && event.orderId === orderId),
    ).toBe(true);

    const ready = await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${kitchenTicketId}/ready`,
      headers: bearer(kitchenToken),
    });
    expect(ready.statusCode).toBe(200);
    const readyTicket = ready.json() as KitchenTicket;
    expect(readyTicket.status).toBe('ready');
    expect(readyTicket.items.every((item) => item.status === 'ready')).toBe(true);

    const readyEvent = events.find((event) => event.type === 'ticket.ready');
    expect(readyEvent).toMatchObject({
      tableName: 'Mesa 8',
      orderId,
      station: 'kitchen',
      items: [{ name: 'Milanesa napolitana', quantity: 1, notes: null }],
    });

    // El mozo ve el cambio de estado al refrescar el pedido.
    const orderRead = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}`,
      headers: bearer(waiterToken),
    });
    const order = orderRead.json() as OrderDto;
    expect(order.items.find((item) => item.productName === 'Milanesa napolitana')?.status).toBe(
      'ready',
    );

    // Marcar listo dos veces no duplica el aviso.
    const again = await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${kitchenTicketId}/ready`,
      headers: bearer(kitchenToken),
    });
    expect(again.statusCode).toBe(200);
    expect(events.filter((event) => event.type === 'ticket.ready')).toHaveLength(1);

    const startAgain = await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${kitchenTicketId}/start`,
      headers: bearer(kitchenToken),
    });
    expect(startAgain.statusCode).toBe(409);
    expect(startAgain.json()).toMatchObject({ error: { code: 'TICKET_ALREADY_READY' } });

    detach();
  });

  it('marca la mesa como demorada cuando la comanda supera el objetivo', async () => {
    const open = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(8), guestCount: 2 },
    });
    const secondOrderId = (open.json() as OrderDto).id;

    await context.app.inject({
      method: 'POST',
      url: `/api/orders/${secondOrderId}/items`,
      headers: bearer(waiterToken),
      payload: { productId: productId(16), quantity: 1 },
    });
    const send = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${secondOrderId}/send`,
      headers: bearer(waiterToken),
    });
    const sent = send.json() as OrderDto;
    const lateTicket = sent.tickets[0]!;

    expect((await getTables(waiterToken, 'Mesa 9'))?.status).toBe('occupied');

    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60_000).toISOString();
    context.connection.sqlite
      .prepare('UPDATE tickets SET sent_at = ? WHERE id = ?')
      .run(thirtyMinutesAgo, lateTicket.id);

    expect((await getTables(waiterToken, 'Mesa 9'))?.status).toBe('delayed');

    await context.app.inject({
      method: 'POST',
      url: `/api/tickets/${lateTicket.id}/ready`,
      headers: bearer(kitchenToken),
    });
    expect((await getTables(waiterToken, 'Mesa 9'))?.status).toBe('occupied');
  });

  it('permite configurar el objetivo de preparación', async () => {
    const before = await context.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: bearer(managerToken),
    });
    expect(before.json()).toMatchObject({ prepTargetMinutes: 15 });

    const update = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { prepTargetMinutes: 25 },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ prepTargetMinutes: 25 });

    const board = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=kitchen',
      headers: bearer(kitchenToken),
    });
    expect(
      (board.json() as KitchenBoard).tickets.every((ticket) => ticket.targetMinutes === 25),
    ).toBe(true);

    const invalid = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { prepTargetMinutes: 0 },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('valida la estación pedida', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/kitchen/board?station=postres',
      headers: bearer(kitchenToken),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });
});
