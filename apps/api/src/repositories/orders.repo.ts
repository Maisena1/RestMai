import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import {
  createId,
  type AddOrderItemInput,
  type AreaWithTables,
  type FrequentProduct,
  type MergeOrdersInput,
  type MoveOrderInput,
  type OpenOrderInput,
  type Order as OrderDto,
  type OrderItem as OrderItemDto,
  type OpenOrderSummary,
  type Product,
  type ServiceMode,
  type TableStatus,
  type TableWithOrder,
  type Ticket as TicketDto,
  type UpdateOrderItemInput,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import {
  areas,
  locations,
  orderItemModifiers,
  orderItems,
  orders,
  payments,
  products,
  tables,
  tickets,
  users,
} from '../db/schema';
import { getProduct } from './catalog.repo';
import { HttpError, isUniqueConstraintError } from '../lib/errors';

const now = (): string => new Date().toISOString();

function orderNotFound(): HttpError {
  return new HttpError(404, 'ORDER_NOT_FOUND', 'El pedido no existe');
}

function requireOpenOrder(db: AppDatabase, tenantId: string, orderId: string) {
  const row = db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
    .get();
  if (!row) throw orderNotFound();
  if (row.status !== 'open') {
    throw new HttpError(409, 'ORDER_NOT_OPEN', 'El pedido ya está cerrado');
  }
  return row;
}

function hasOpenOrder(db: AppDatabase, tenantId: string, tableId: string): boolean {
  return Boolean(
    db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(eq(orders.tenantId, tenantId), eq(orders.tableId, tableId), eq(orders.status, 'open')),
      )
      .get(),
  );
}

/* ------------------------------------------------------------------ */
/* Salón                                                               */
/* ------------------------------------------------------------------ */

function getOpenOrderSummaries(db: AppDatabase, tenantId: string): Map<string, OpenOrderSummary> {
  const openOrders = db
    .select({
      id: orders.id,
      tableId: orders.tableId,
      status: orders.status,
      guestCount: orders.guestCount,
      openedAt: orders.openedAt,
    })
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.status, 'open')))
    .all();

  if (openOrders.length === 0) return new Map();

  const orderIds = openOrders.map((order) => order.id);
  const aggregates = db
    .select({
      orderId: orderItems.orderId,
      itemCount: sql<number>`coalesce(sum(${orderItems.quantity}), 0)`,
      pendingItemCount: sql<number>`coalesce(sum(case when ${orderItems.status} = 'pending' then ${orderItems.quantity} else 0 end), 0)`,
      totalCents: sql<number>`coalesce(sum(${orderItems.unitPriceCents} * ${orderItems.quantity}), 0)`,
    })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        inArray(orderItems.orderId, orderIds),
        ne(orderItems.status, 'cancelled'),
      ),
    )
    .groupBy(orderItems.orderId)
    .all();

  const byOrder = new Map(aggregates.map((row) => [row.orderId, row]));

  return new Map(
    openOrders.map((order) => {
      const aggregate = byOrder.get(order.id);
      const summary: OpenOrderSummary = {
        id: order.id,
        tableId: order.tableId,
        status: order.status,
        guestCount: order.guestCount,
        openedAt: order.openedAt,
        itemCount: Number(aggregate?.itemCount ?? 0),
        pendingItemCount: Number(aggregate?.pendingItemCount ?? 0),
        totalCents: Number(aggregate?.totalCents ?? 0),
      };
      return [order.tableId, summary];
    }),
  );
}

/**
 * Mesas con alguna comanda activa que superó el tiempo objetivo del local.
 * Se calcula al listar el salón: no hace falta un job en segundo plano.
 */
function getDelayedTableIds(db: AppDatabase, tenantId: string): Set<string> {
  const rows = db
    .select({ tableId: orders.tableId })
    .from(tickets)
    .innerJoin(orders, eq(orders.id, tickets.orderId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .where(
      and(
        eq(tickets.tenantId, tenantId),
        eq(orders.tenantId, tenantId),
        eq(orders.status, 'open'),
        inArray(tickets.status, ['pending', 'in_progress']),
        sql`(julianday('now') - julianday(${tickets.sentAt})) * 24 * 60 > ${locations.prepTargetMinutes}`,
      ),
    )
    .all();

  return new Set(rows.map((row) => row.tableId));
}

export function listAreasWithTables(db: AppDatabase, tenantId: string): AreaWithTables[] {
  const areaRows = db
    .select()
    .from(areas)
    .where(eq(areas.tenantId, tenantId))
    .orderBy(asc(areas.sortOrder), asc(areas.name))
    .all();

  const tableRows = db
    .select()
    .from(tables)
    .where(and(eq(tables.tenantId, tenantId), isNull(tables.archivedAt)))
    .orderBy(asc(tables.name))
    .all();

  const summaries = getOpenOrderSummaries(db, tenantId);
  const delayedTables = getDelayedTableIds(db, tenantId);

  const tablesByArea = new Map<string, TableWithOrder[]>();
  for (const table of tableRows) {
    const openOrder = summaries.get(table.id) ?? null;
    const status: TableStatus = openOrder
      ? table.status === 'bill_requested'
        ? 'bill_requested'
        : delayedTables.has(table.id)
          ? 'delayed'
          : 'occupied'
      : 'free';

    const list = tablesByArea.get(table.areaId) ?? [];
    list.push({
      id: table.id,
      areaId: table.areaId,
      name: table.name,
      seats: table.seats,
      status,
      openOrder,
    });
    tablesByArea.set(table.areaId, list);
  }

  return areaRows.map((area) => ({
    id: area.id,
    name: area.name,
    sortOrder: Number(area.sortOrder),
    tables: tablesByArea.get(area.id) ?? [],
  }));
}

/* ------------------------------------------------------------------ */
/* Pedidos                                                             */
/* ------------------------------------------------------------------ */

function loadOrderItems(db: AppDatabase, tenantId: string, orderId: string): OrderItemDto[] {
  const itemRows = db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)))
    .orderBy(asc(orderItems.createdAt), sql`order_items.rowid asc`)
    .all();

  if (itemRows.length === 0) return [];

  const itemIds = itemRows.map((item) => item.id);
  const modifierRows = db
    .select()
    .from(orderItemModifiers)
    .where(
      and(
        eq(orderItemModifiers.tenantId, tenantId),
        inArray(orderItemModifiers.orderItemId, itemIds),
      ),
    )
    .orderBy(asc(orderItemModifiers.sortOrder))
    .all();

  const modifiersByItem = new Map<string, OrderItemDto['modifiers']>();
  for (const modifier of modifierRows) {
    const list = modifiersByItem.get(modifier.orderItemId) ?? [];
    list.push({
      id: modifier.id,
      modifierId: modifier.modifierId,
      groupName: modifier.groupName,
      name: modifier.name,
      priceCents: modifier.priceCents,
    });
    modifiersByItem.set(modifier.orderItemId, list);
  }

  return itemRows.map((item) => ({
    id: item.id,
    orderId: item.orderId,
    productId: item.productId,
    productName: item.productName,
    quantity: item.quantity,
    basePriceCents: item.basePriceCents,
    unitPriceCents: item.unitPriceCents,
    totalCents: item.unitPriceCents * item.quantity,
    station: item.station,
    notes: item.notes,
    status: item.status,
    ticketId: item.ticketId,
    modifiers: modifiersByItem.get(item.id) ?? [],
    createdAt: item.createdAt,
  }));
}

export function getOrder(db: AppDatabase, tenantId: string, orderId: string): OrderDto {
  const row = db
    .select({
      order: orders,
      tableName: tables.name,
      openedByName: users.name,
    })
    .from(orders)
    .innerJoin(tables, eq(tables.id, orders.tableId))
    .leftJoin(users, eq(users.id, orders.openedBy))
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
    .get();

  if (!row) throw orderNotFound();

  const items = loadOrderItems(db, tenantId, orderId);

  const ticketRows = db
    .select({
      ticket: tickets,
      sentByName: users.name,
    })
    .from(tickets)
    .leftJoin(users, eq(users.id, tickets.sentBy))
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, orderId)))
    .orderBy(asc(tickets.number))
    .all();

  const itemsByTicket = new Map<string, OrderItemDto[]>();
  for (const item of items) {
    if (!item.ticketId) continue;
    const list = itemsByTicket.get(item.ticketId) ?? [];
    list.push(item);
    itemsByTicket.set(item.ticketId, list);
  }

  const ticketDtos: TicketDto[] = ticketRows.map(({ ticket, sentByName }) => ({
    id: ticket.id,
    orderId: ticket.orderId,
    tableId: ticket.tableId,
    tableName: row.tableName,
    station: ticket.station,
    number: ticket.number,
    status: ticket.status,
    sentAt: ticket.sentAt,
    sentByName: sentByName ?? null,
    items: itemsByTicket.get(ticket.id) ?? [],
  }));

  const activeItems = items.filter((item) => item.status !== 'cancelled');
  const subtotalCents = activeItems.reduce((total, item) => total + item.totalCents, 0);

  return {
    id: row.order.id,
    tenantId: row.order.tenantId,
    locationId: row.order.locationId,
    tableId: row.order.tableId,
    tableName: row.tableName,
    status: row.order.status,
    guestCount: row.order.guestCount,
    notes: row.order.notes,
    openedAt: row.order.openedAt,
    closedAt: row.order.closedAt,
    openedByName: row.openedByName ?? null,
    items,
    tickets: ticketDtos,
    itemCount: activeItems.reduce((total, item) => total + item.quantity, 0),
    subtotalCents,
    totalCents: subtotalCents,
  };
}

export function openTableOrder(
  db: AppDatabase,
  tenantId: string,
  input: OpenOrderInput,
  userId: string,
): OrderDto {
  const table = db
    .select()
    .from(tables)
    .where(
      and(eq(tables.id, input.tableId), eq(tables.tenantId, tenantId), isNull(tables.archivedAt)),
    )
    .get();

  if (!table) throw new HttpError(404, 'TABLE_NOT_FOUND', 'La mesa no existe');
  if (hasOpenOrder(db, tenantId, table.id)) {
    throw new HttpError(
      409,
      'TABLE_OCCUPIED',
      'La mesa ya tiene un pedido abierto. Entrá al pedido existente.',
    );
  }

  const orderId = createId();
  try {
    db.transaction((tx) => {
      tx.insert(orders)
        .values({
          id: orderId,
          tenantId,
          locationId: table.locationId,
          tableId: table.id,
          guestCount: input.guestCount,
          notes: input.notes ?? null,
          openedBy: userId,
        })
        .run();
      tx.update(tables)
        .set({ status: 'occupied', updatedAt: now() })
        .where(eq(tables.id, table.id))
        .run();
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new HttpError(409, 'TABLE_OCCUPIED', 'La mesa ya tiene un pedido abierto');
    }
    throw error;
  }

  return getOrder(db, tenantId, orderId);
}

interface ChosenModifier {
  groupId: string;
  groupName: string;
  modifierId: string;
  name: string;
  priceCents: number;
  sortOrder: number;
}

function resolveModifiers(product: Product, requestedIds: readonly string[]): ChosenModifier[] {
  if (!product.active) {
    throw new HttpError(400, 'PRODUCT_UNAVAILABLE', 'El producto no está disponible en el menú');
  }

  const uniqueIds = [...new Set(requestedIds)];
  if (uniqueIds.length !== requestedIds.length) {
    throw new HttpError(400, 'DUPLICATE_MODIFIER', 'Elegiste la misma opción más de una vez');
  }

  const chosen: ChosenModifier[] = [];
  let cursor = 0;

  for (const group of product.modifierGroups) {
    const selected = group.modifiers.filter((modifier) => uniqueIds.includes(modifier.id));

    if (selected.some((modifier) => !modifier.active)) {
      throw new HttpError(400, 'MODIFIER_UNAVAILABLE', 'Una de las opciones ya no está disponible');
    }
    if (selected.length < group.minSelect) {
      throw new HttpError(
        400,
        'MODIFIER_REQUIRED',
        `Elegí al menos ${group.minSelect} opción(es) de "${group.name}"`,
      );
    }
    if (selected.length > group.maxSelect) {
      throw new HttpError(
        400,
        'MODIFIER_LIMIT',
        `Podés elegir hasta ${group.maxSelect} opción(es) de "${group.name}"`,
      );
    }

    for (const modifier of selected) {
      chosen.push({
        groupId: group.id,
        groupName: group.name,
        modifierId: modifier.id,
        name: modifier.name,
        priceCents: modifier.priceCents,
        sortOrder: cursor++,
      });
    }
  }

  const knownIds = new Set(chosen.map((modifier) => modifier.modifierId));
  if (uniqueIds.some((id) => !knownIds.has(id))) {
    throw new HttpError(400, 'INVALID_MODIFIER', 'Alguna opción no pertenece al producto');
  }

  return chosen;
}

export function addItemToOrder(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  input: AddOrderItemInput,
  userId: string,
): OrderDto {
  requireOpenOrder(db, tenantId, orderId);
  const product = getProduct(db, tenantId, input.productId);
  const chosen = resolveModifiers(product, input.modifierIds);

  const unitPriceCents =
    product.priceCents + chosen.reduce((total, modifier) => total + modifier.priceCents, 0);
  const itemId = createId();

  db.transaction((tx) => {
    tx.insert(orderItems)
      .values({
        id: itemId,
        tenantId,
        orderId,
        productId: product.id,
        productName: product.name,
        basePriceCents: product.priceCents,
        unitPriceCents,
        quantity: input.quantity,
        station: product.station,
        notes: input.notes ?? null,
        createdBy: userId,
      })
      .run();

    if (chosen.length > 0) {
      tx.insert(orderItemModifiers)
        .values(
          chosen.map((modifier) => ({
            id: createId(),
            tenantId,
            orderItemId: itemId,
            modifierId: modifier.modifierId,
            groupId: modifier.groupId,
            groupName: modifier.groupName,
            name: modifier.name,
            priceCents: modifier.priceCents,
            sortOrder: modifier.sortOrder,
          })),
        )
        .run();
    }
  });

  return getOrder(db, tenantId, orderId);
}

function requirePendingItem(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  itemId: string,
): typeof orderItems.$inferSelect {
  const item = db
    .select()
    .from(orderItems)
    .where(
      and(
        eq(orderItems.id, itemId),
        eq(orderItems.orderId, orderId),
        eq(orderItems.tenantId, tenantId),
      ),
    )
    .get();

  if (!item) throw new HttpError(404, 'ORDER_ITEM_NOT_FOUND', 'El ítem no pertenece al pedido');
  if (item.ticketId !== null || item.status !== 'pending') {
    throw new HttpError(
      409,
      'ITEM_NOT_EDITABLE',
      'El ítem ya se envió a cocina y no se puede editar',
    );
  }
  return item;
}

export function updateOrderItem(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  itemId: string,
  input: UpdateOrderItemInput,
): OrderDto {
  requireOpenOrder(db, tenantId, orderId);
  requirePendingItem(db, tenantId, orderId, itemId);

  db.update(orderItems)
    .set({
      ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      updatedAt: now(),
    })
    .where(and(eq(orderItems.id, itemId), eq(orderItems.tenantId, tenantId)))
    .run();

  return getOrder(db, tenantId, orderId);
}

export function removeOrderItem(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  itemId: string,
): OrderDto {
  requireOpenOrder(db, tenantId, orderId);
  requirePendingItem(db, tenantId, orderId, itemId);

  db.delete(orderItems)
    .where(and(eq(orderItems.id, itemId), eq(orderItems.tenantId, tenantId)))
    .run();

  return getOrder(db, tenantId, orderId);
}

export function sendOrderItems(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  userId: string,
): OrderDto {
  const order = requireOpenOrder(db, tenantId, orderId);

  const pending = db
    .select()
    .from(orderItems)
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        eq(orderItems.orderId, orderId),
        eq(orderItems.status, 'pending'),
      ),
    )
    .orderBy(asc(orderItems.createdAt), sql`order_items.rowid asc`)
    .all();

  if (pending.length === 0) {
    throw new HttpError(400, 'NO_PENDING_ITEMS', 'No hay ítems nuevos para enviar');
  }

  const maxRow = db
    .select({ value: sql<number>`coalesce(max(${tickets.number}), 0)` })
    .from(tickets)
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, orderId)))
    .get();
  let nextNumber = Number(maxRow?.value ?? 0) + 1;

  const byStation = new Map<'kitchen' | 'bar', typeof pending>();
  for (const item of pending) {
    const list = byStation.get(item.station) ?? [];
    list.push(item);
    byStation.set(item.station, list);
  }

  db.transaction((tx) => {
    for (const [station, stationItems] of byStation) {
      const ticketId = createId();
      tx.insert(tickets)
        .values({
          id: ticketId,
          tenantId,
          orderId,
          tableId: order.tableId,
          station,
          number: nextNumber,
          sentBy: userId,
        })
        .run();
      nextNumber += 1;

      tx.update(orderItems)
        .set({ ticketId, status: 'new', updatedAt: now() })
        .where(
          inArray(
            orderItems.id,
            stationItems.map((item) => item.id),
          ),
        )
        .run();
    }
  });

  return getOrder(db, tenantId, orderId);
}

export function moveOrder(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  input: MoveOrderInput,
): OrderDto {
  const order = requireOpenOrder(db, tenantId, orderId);
  if (order.tableId === input.tableId) {
    throw new HttpError(400, 'SAME_TABLE', 'El pedido ya está en esa mesa');
  }

  const target = db
    .select()
    .from(tables)
    .where(
      and(eq(tables.id, input.tableId), eq(tables.tenantId, tenantId), isNull(tables.archivedAt)),
    )
    .get();
  if (!target) throw new HttpError(404, 'TABLE_NOT_FOUND', 'La mesa destino no existe');
  if (hasOpenOrder(db, tenantId, target.id)) {
    throw new HttpError(409, 'TABLE_OCCUPIED', 'La mesa destino ya tiene un pedido abierto');
  }

  db.transaction((tx) => {
    tx.update(orders)
      .set({ tableId: target.id, updatedAt: now() })
      .where(eq(orders.id, order.id))
      .run();
    tx.update(tickets)
      .set({ tableId: target.id, updatedAt: now() })
      .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, order.id)))
      .run();
    tx.update(tables)
      .set({ status: 'occupied', updatedAt: now() })
      .where(eq(tables.id, target.id))
      .run();
    tx.update(tables)
      .set({ status: 'free', updatedAt: now() })
      .where(eq(tables.id, order.tableId))
      .run();
  });

  return getOrder(db, tenantId, orderId);
}

export function mergeOrders(
  db: AppDatabase,
  tenantId: string,
  targetOrderId: string,
  input: MergeOrdersInput,
): OrderDto {
  const target = requireOpenOrder(db, tenantId, targetOrderId);
  if (input.sourceOrderId === targetOrderId) {
    throw new HttpError(400, 'SAME_ORDER', 'No podés unir un pedido consigo mismo');
  }
  const source = requireOpenOrder(db, tenantId, input.sourceOrderId);

  const maxRow = db
    .select({ value: sql<number>`coalesce(max(${tickets.number}), 0)` })
    .from(tickets)
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, targetOrderId)))
    .get();
  let nextNumber = Number(maxRow?.value ?? 0) + 1;

  const sourceTickets = db
    .select()
    .from(tickets)
    .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, source.id)))
    .orderBy(asc(tickets.sentAt), asc(tickets.number))
    .all();

  db.transaction((tx) => {
    for (const ticket of sourceTickets) {
      tx.update(tickets)
        .set({
          orderId: target.id,
          tableId: target.tableId,
          number: nextNumber,
          updatedAt: now(),
        })
        .where(eq(tickets.id, ticket.id))
        .run();
      nextNumber += 1;
    }

    tx.update(orderItems)
      .set({ orderId: target.id, updatedAt: now() })
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, source.id)))
      .run();

    tx.update(orders)
      .set({ status: 'merged', closedAt: now(), updatedAt: now() })
      .where(eq(orders.id, source.id))
      .run();

    tx.update(tables)
      .set({ status: 'free', updatedAt: now() })
      .where(eq(tables.id, source.tableId))
      .run();
  });

  return getOrder(db, tenantId, targetOrderId);
}

export function cancelOrder(db: AppDatabase, tenantId: string, orderId: string): void {
  const order = requireOpenOrder(db, tenantId, orderId);

  const paid = db
    .select({ id: payments.id })
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.orderId, order.id)))
    .get();
  if (paid) {
    throw new HttpError(
      409,
      'ORDER_HAS_PAYMENTS',
      'La mesa tiene pagos registrados: deshacelos antes de cancelar',
    );
  }

  db.transaction((tx) => {
    tx.update(orderItems)
      .set({ status: 'cancelled', updatedAt: now() })
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, order.id)))
      .run();
    tx.update(tickets)
      .set({ status: 'cancelled', updatedAt: now() })
      .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, order.id)))
      .run();
    tx.update(orders)
      .set({ status: 'cancelled', closedAt: now(), updatedAt: now() })
      .where(eq(orders.id, order.id))
      .run();
    tx.update(tables)
      .set({ status: 'free', updatedAt: now() })
      .where(eq(tables.id, order.tableId))
      .run();
  });
}

/**
 * Confirma lo cargado en la mesa según el modo del local:
 * - Completo: envía las comandas a cocina/barra (mismo flujo de siempre).
 * - Lite: marca los ítems como servidos en la mesa, sin comandas ni estaciones.
 */
export function confirmOrderItems(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  userId: string,
): { order: OrderDto; serviceMode: ServiceMode } {
  const order = requireOpenOrder(db, tenantId, orderId);
  const location = db
    .select({ serviceMode: locations.serviceMode })
    .from(locations)
    .where(eq(locations.id, order.locationId))
    .get();
  const serviceMode: ServiceMode = location?.serviceMode ?? 'full';

  if (serviceMode === 'full') {
    return { order: sendOrderItems(db, tenantId, orderId, userId), serviceMode };
  }

  const pending = db
    .select({ id: orderItems.id })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        eq(orderItems.orderId, orderId),
        eq(orderItems.status, 'pending'),
      ),
    )
    .all();
  if (pending.length === 0) {
    throw new HttpError(409, 'NO_PENDING_ITEMS', 'No hay ítems para confirmar');
  }

  db.update(orderItems)
    .set({ status: 'delivered', updatedAt: now() })
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        eq(orderItems.orderId, orderId),
        eq(orderItems.status, 'pending'),
      ),
    )
    .run();

  return { order: getOrder(db, tenantId, orderId), serviceMode };
}

/** El mozo pide la cuenta: la mesa queda marcada hasta que se cobre. */
export function requestBill(db: AppDatabase, tenantId: string, orderId: string): OrderDto {
  const order = requireOpenOrder(db, tenantId, orderId);
  db.update(tables)
    .set({ status: 'bill_requested', updatedAt: now() })
    .where(eq(tables.id, order.tableId))
    .run();
  return getOrder(db, tenantId, orderId);
}

export function listFrequentProducts(
  db: AppDatabase,
  tenantId: string,
  limit = 8,
): FrequentProduct[] {
  const rows = db
    .select({
      productId: orderItems.productId,
      name: products.name,
      quantity: sql<number>`sum(${orderItems.quantity})`,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        eq(products.tenantId, tenantId),
        eq(products.active, true),
        ne(orderItems.status, 'cancelled'),
      ),
    )
    .groupBy(orderItems.productId, products.name)
    .orderBy(desc(sql`sum(${orderItems.quantity})`), asc(products.name))
    .limit(limit)
    .all();

  return rows.map((row) => ({
    productId: row.productId,
    name: row.name,
    quantity: Number(row.quantity),
  }));
}
