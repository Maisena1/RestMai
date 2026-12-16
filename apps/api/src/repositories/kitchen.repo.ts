import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  type KitchenBoard,
  type KitchenTicket,
  type LocationSettings,
  type OrderItem,
  type Station,
  type UpdateSettingsInput,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import {
  locations,
  orderItemModifiers,
  orderItems,
  orders,
  tables,
  tickets,
  users,
} from '../db/schema';
import { HttpError } from '../lib/errors';

const now = (): string => new Date().toISOString();

const ACTIVE_TICKET_STATUSES = ['pending', 'in_progress', 'ready'] as const;

function loadTicketItems(
  db: AppDatabase,
  tenantId: string,
  ticketIds: readonly string[],
): Map<string, OrderItem[]> {
  if (ticketIds.length === 0) return new Map();

  const itemRows = db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, tenantId), inArray(orderItems.ticketId, [...ticketIds])))
    .orderBy(asc(orderItems.createdAt))
    .all();

  if (itemRows.length === 0) return new Map();

  const modifierRows = db
    .select()
    .from(orderItemModifiers)
    .where(
      and(
        eq(orderItemModifiers.tenantId, tenantId),
        inArray(
          orderItemModifiers.orderItemId,
          itemRows.map((item) => item.id),
        ),
      ),
    )
    .orderBy(asc(orderItemModifiers.sortOrder))
    .all();

  const modifiersByItem = new Map<string, OrderItem['modifiers']>();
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

  const byTicket = new Map<string, OrderItem[]>();
  for (const item of itemRows) {
    if (!item.ticketId) continue;
    const list = byTicket.get(item.ticketId) ?? [];
    list.push({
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
    });
    byTicket.set(item.ticketId, list);
  }

  return byTicket;
}

export function getKitchenBoard(db: AppDatabase, tenantId: string, station: Station): KitchenBoard {
  const rows = db
    .select({
      ticket: tickets,
      tableName: tables.name,
      sentByName: users.name,
      guestCount: orders.guestCount,
      targetMinutes: locations.prepTargetMinutes,
    })
    .from(tickets)
    .innerJoin(orders, eq(orders.id, tickets.orderId))
    .innerJoin(tables, eq(tables.id, tickets.tableId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .leftJoin(users, eq(users.id, tickets.sentBy))
    .where(
      and(
        eq(tickets.tenantId, tenantId),
        eq(tickets.station, station),
        eq(orders.status, 'open'),
        inArray(tickets.status, [...ACTIVE_TICKET_STATUSES]),
      ),
    )
    .orderBy(asc(tickets.sentAt), asc(tickets.number))
    .all();

  const itemsByTicket = loadTicketItems(
    db,
    tenantId,
    rows.map((row) => row.ticket.id),
  );

  const boardTickets: KitchenTicket[] = rows.map(
    ({ ticket, tableName, sentByName, guestCount, targetMinutes }) => ({
      id: ticket.id,
      orderId: ticket.orderId,
      tableId: ticket.tableId,
      tableName,
      station: ticket.station,
      number: ticket.number,
      status: ticket.status as KitchenTicket['status'],
      sentAt: ticket.sentAt,
      sentByName: sentByName ?? null,
      guestCount,
      targetMinutes,
      items: itemsByTicket.get(ticket.id) ?? [],
    }),
  );

  return { station, generatedAt: now(), tickets: boardTickets };
}

function requireTicket(db: AppDatabase, tenantId: string, ticketId: string) {
  const row = db
    .select({
      ticket: tickets,
      tableName: tables.name,
      sentByName: users.name,
      guestCount: orders.guestCount,
      targetMinutes: locations.prepTargetMinutes,
      orderStatus: orders.status,
    })
    .from(tickets)
    .innerJoin(orders, eq(orders.id, tickets.orderId))
    .innerJoin(tables, eq(tables.id, tickets.tableId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .leftJoin(users, eq(users.id, tickets.sentBy))
    .where(and(eq(tickets.id, ticketId), eq(tickets.tenantId, tenantId)))
    .get();

  if (!row) {
    throw new HttpError(404, 'TICKET_NOT_FOUND', 'La comanda no existe');
  }
  if (row.ticket.status === 'cancelled') {
    throw new HttpError(409, 'TICKET_CANCELLED', 'La comanda fue cancelada');
  }
  if (row.orderStatus !== 'open') {
    throw new HttpError(409, 'ORDER_NOT_OPEN', 'El pedido ya está cerrado');
  }
  return row;
}

function buildTicket(
  db: AppDatabase,
  tenantId: string,
  row: ReturnType<typeof requireTicket>,
): KitchenTicket {
  const items = loadTicketItems(db, tenantId, [row.ticket.id]).get(row.ticket.id) ?? [];
  return {
    id: row.ticket.id,
    orderId: row.ticket.orderId,
    tableId: row.ticket.tableId,
    tableName: row.tableName,
    station: row.ticket.station,
    number: row.ticket.number,
    status: row.ticket.status as KitchenTicket['status'],
    sentAt: row.ticket.sentAt,
    sentByName: row.sentByName ?? null,
    guestCount: row.guestCount,
    targetMinutes: row.targetMinutes,
    items,
  };
}

export interface TicketTransitionResult {
  ticket: KitchenTicket;
  changed: boolean;
}

/** Cocina/barra toma la comanda: los ítems nuevos pasan a "en preparación". */
export function startTicket(
  db: AppDatabase,
  tenantId: string,
  ticketId: string,
): TicketTransitionResult {
  const row = requireTicket(db, tenantId, ticketId);
  if (row.ticket.status === 'ready') {
    throw new HttpError(409, 'TICKET_ALREADY_READY', 'La comanda ya está lista');
  }
  if (row.ticket.status === 'in_progress') {
    return { ticket: buildTicket(db, tenantId, row), changed: false };
  }

  db.transaction((tx) => {
    tx.update(orderItems)
      .set({ status: 'preparing', updatedAt: now() })
      .where(
        and(
          eq(orderItems.tenantId, tenantId),
          eq(orderItems.ticketId, ticketId),
          eq(orderItems.status, 'new'),
        ),
      )
      .run();
    tx.update(tickets)
      .set({ status: 'in_progress', updatedAt: now() })
      .where(eq(tickets.id, ticketId))
      .run();
  });

  const updated = requireTicket(db, tenantId, ticketId);
  return { ticket: buildTicket(db, tenantId, updated), changed: true };
}

/** Cocina/barra termina la comanda: avisa al mozo que está lista. */
export function markTicketReady(
  db: AppDatabase,
  tenantId: string,
  ticketId: string,
): TicketTransitionResult {
  const row = requireTicket(db, tenantId, ticketId);
  if (row.ticket.status === 'ready') {
    return { ticket: buildTicket(db, tenantId, row), changed: false };
  }

  db.transaction((tx) => {
    tx.update(orderItems)
      .set({ status: 'ready', updatedAt: now() })
      .where(
        and(
          eq(orderItems.tenantId, tenantId),
          eq(orderItems.ticketId, ticketId),
          inArray(orderItems.status, ['new', 'preparing']),
        ),
      )
      .run();
    tx.update(tickets)
      .set({ status: 'ready', readyAt: now(), updatedAt: now() })
      .where(eq(tickets.id, ticketId))
      .run();
  });

  const updated = requireTicket(db, tenantId, ticketId);
  return { ticket: buildTicket(db, tenantId, updated), changed: true };
}

/* ------------------------------------------------------------------ */
/* Ajustes del local                                                   */
/* ------------------------------------------------------------------ */

export function getLocationSettings(
  db: AppDatabase,
  tenantId: string,
  locationId: string | null,
): LocationSettings {
  const row = locationId
    ? db
        .select()
        .from(locations)
        .where(and(eq(locations.id, locationId), eq(locations.tenantId, tenantId)))
        .get()
    : db
        .select()
        .from(locations)
        .where(eq(locations.tenantId, tenantId))
        .orderBy(asc(locations.createdAt))
        .get();

  if (!row) throw new HttpError(404, 'LOCATION_NOT_FOUND', 'El local no existe');

  return {
    locationId: row.id,
    locationName: row.name,
    prepTargetMinutes: row.prepTargetMinutes,
    serviceMode: row.serviceMode,
    printerName: row.printerName,
    autoPrint: row.autoPrint,
  };
}

export function updateLocationSettings(
  db: AppDatabase,
  tenantId: string,
  locationId: string | null,
  input: UpdateSettingsInput,
): LocationSettings {
  const current = getLocationSettings(db, tenantId, locationId);
  db.update(locations)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.prepTargetMinutes !== undefined
        ? { prepTargetMinutes: input.prepTargetMinutes }
        : {}),
      ...(input.serviceMode !== undefined ? { serviceMode: input.serviceMode } : {}),
      ...(input.printerName !== undefined ? { printerName: input.printerName } : {}),
      ...(input.autoPrint !== undefined ? { autoPrint: input.autoPrint } : {}),
    })
    .where(and(eq(locations.id, current.locationId), eq(locations.tenantId, tenantId)))
    .run();
  return getLocationSettings(db, tenantId, current.locationId);
}
