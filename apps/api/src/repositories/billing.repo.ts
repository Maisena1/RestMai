import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import {
  type BillLine,
  type BillSummary,
  type CashSessionSummary,
  type CashSessionSale,
  type CloseCashSessionInput,
  type OpenCashSessionInput,
  type Payment,
  type PaymentMethod,
  type RegisterPaymentInput,
} from '@restmai/shared';
import { createId } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import {
  cashSessions,
  locations,
  orderItemModifiers,
  orderItems,
  orders,
  payments,
  tables,
  tickets,
  users,
} from '../db/schema';
import { HttpError } from '../lib/errors';
import { applySaleStock, reverseSaleStock } from './stock.repo';

const now = (): string => new Date().toISOString();

/** El mismo tipo que recibe el callback de `db.transaction`. */
type Tx = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

/* ------------------------------------------------------------------ */
/* Cuenta de una mesa                                                 */
/* ------------------------------------------------------------------ */

function requireOrder(db: AppDatabase, tenantId: string, orderId: string) {
  const row = db
    .select({ order: orders, tableName: tables.name, locationName: locations.name })
    .from(orders)
    .innerJoin(tables, eq(tables.id, orders.tableId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
    .get();

  if (!row) throw new HttpError(404, 'ORDER_NOT_FOUND', 'El pedido no existe');
  return row;
}

function loadBillLines(db: AppDatabase, tenantId: string, orderId: string): BillLine[] {
  const itemRows = db
    .select()
    .from(orderItems)
    .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)))
    .orderBy(asc(orderItems.createdAt), sql`order_items.rowid asc`)
    .all();

  const activeItems = itemRows.filter((item) => item.status !== 'cancelled');
  if (activeItems.length === 0) return [];

  const modifierRows = db
    .select()
    .from(orderItemModifiers)
    .where(
      and(
        eq(orderItemModifiers.tenantId, tenantId),
        inArray(
          orderItemModifiers.orderItemId,
          activeItems.map((item) => item.id),
        ),
      ),
    )
    .orderBy(asc(orderItemModifiers.sortOrder))
    .all();
  const modifiersByItem = new Map<string, string[]>();
  for (const modifier of modifierRows) {
    const list = modifiersByItem.get(modifier.orderItemId) ?? [];
    list.push(modifier.name);
    modifiersByItem.set(modifier.orderItemId, list);
  }

  return activeItems.map((item) => ({
    id: item.id,
    productName: item.productName,
    quantity: item.quantity,
    unitPriceCents: item.unitPriceCents,
    totalCents: item.unitPriceCents * item.quantity,
    status: item.status,
    modifiers: modifiersByItem.get(item.id) ?? [],
  }));
}

function loadPayments(db: AppDatabase, tenantId: string, orderId: string): Payment[] {
  const rows = db
    .select({ payment: payments, createdByName: users.name })
    .from(payments)
    .leftJoin(users, eq(users.id, payments.createdBy))
    .where(and(eq(payments.tenantId, tenantId), eq(payments.orderId, orderId)))
    .orderBy(asc(payments.paidAt), asc(payments.createdAt))
    .all();

  return rows.map(({ payment, createdByName }) => ({
    id: payment.id,
    orderId: payment.orderId,
    method: payment.method,
    amountCents: payment.amountCents,
    tipCents: payment.tipCents,
    reference: payment.reference,
    paidAt: payment.paidAt,
    createdByName: createdByName ?? null,
  }));
}

export function getBill(db: AppDatabase, tenantId: string, orderId: string): BillSummary {
  const { order, tableName, locationName } = requireOrder(db, tenantId, orderId);
  const lines = loadBillLines(db, tenantId, orderId);
  const paymentList = loadPayments(db, tenantId, orderId);

  const totalCents = lines.reduce((total, line) => total + line.totalCents, 0);
  const paidCents = paymentList.reduce((total, payment) => total + payment.amountCents, 0);
  const tipCents = paymentList.reduce((total, payment) => total + payment.tipCents, 0);

  return {
    orderId: order.id,
    locationName,
    tableName,
    guestCount: order.guestCount,
    openedAt: order.openedAt,
    orderStatus: order.status,
    subtotalCents: totalCents,
    totalCents,
    paidCents,
    tipCents,
    dueCents: Math.max(0, totalCents - paidCents),
    lines,
    payments: paymentList,
  };
}

function requireOpenCashSession(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
): typeof cashSessions.$inferSelect {
  const session = db
    .select()
    .from(cashSessions)
    .where(
      and(
        eq(cashSessions.tenantId, tenantId),
        eq(cashSessions.locationId, locationId),
        eq(cashSessions.status, 'open'),
      ),
    )
    .get();

  if (!session) {
    throw new HttpError(409, 'CASH_SESSION_CLOSED', 'Abrí la caja antes de cobrar');
  }
  return session;
}

export interface PaymentResult {
  bill: BillSummary;
  closed: boolean;
}

export function registerPayment(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  input: RegisterPaymentInput,
  userId: string,
): PaymentResult {
  const { order } = requireOrder(db, tenantId, orderId);
  if (order.status !== 'open') {
    throw new HttpError(409, 'ORDER_NOT_OPEN', 'El pedido ya está cerrado');
  }

  const session = requireOpenCashSession(db, tenantId, order.locationId);
  const bill = getBill(db, tenantId, orderId);
  if (input.amountCents > bill.dueCents) {
    throw new HttpError(
      400,
      'PAYMENT_EXCEEDS_DUE',
      'El pago supera lo que falta cobrar de la mesa',
    );
  }

  const paidAt = now();
  const closesOrder = bill.dueCents - input.amountCents === 0;

  db.transaction((tx) => {
    tx.insert(payments)
      .values({
        id: createId(),
        tenantId,
        orderId,
        cashSessionId: session.id,
        method: input.method,
        amountCents: input.amountCents,
        tipCents: input.tipCents,
        reference: input.reference ?? null,
        createdBy: userId,
        paidAt,
      })
      .run();

    if (closesOrder) {
      tx.update(orders)
        .set({ status: 'closed', closedAt: paidAt, updatedAt: paidAt })
        .where(eq(orders.id, orderId))
        .run();
      tx.update(tables)
        .set({ status: 'free', updatedAt: paidAt })
        .where(eq(tables.id, order.tableId))
        .run();
      // La venta consume los insumos de las recetas de cada producto vendido.
      applySaleStock(tx, tenantId, orderId);
    }
  });

  return { bill: getBill(db, tenantId, orderId), closed: closesOrder };
}

export function removePayment(
  db: AppDatabase,
  tenantId: string,
  orderId: string,
  paymentId: string,
): BillSummary {
  const { order } = requireOrder(db, tenantId, orderId);
  const payment = db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.id, paymentId),
        eq(payments.orderId, orderId),
        eq(payments.tenantId, tenantId),
      ),
    )
    .get();
  if (!payment) throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'El pago no existe');

  if (order.status === 'closed') {
    // Se puede corregir un cobro mal cargado mientras la mesa no tenga otro pedido.
    const otherOpen = db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.tableId, order.tableId), eq(orders.status, 'open')))
      .get();
    if (otherOpen) {
      throw new HttpError(
        409,
        'TABLE_REOPENED',
        'La mesa ya tiene otro pedido abierto: no se puede deshacer el cobro',
      );
    }
  }

  db.transaction((tx) => {
    tx.delete(payments).where(eq(payments.id, paymentId)).run();

    if (order.status === 'closed') {
      tx.update(orders)
        .set({ status: 'open', closedAt: null, updatedAt: now() })
        .where(eq(orders.id, orderId))
        .run();
      tx.update(tables)
        .set({ status: 'occupied', updatedAt: now() })
        .where(eq(tables.id, order.tableId))
        .run();
      reverseSaleStock(tx, tenantId, orderId);
    }
  });

  return getBill(db, tenantId, orderId);
}

/** Recalcula el arqueo guardado de un turno cerrado tras borrar ventas. */
function recalculateClosedSession(tx: Tx, tenantId: string, sessionId: string): void {
  const session = tx
    .select()
    .from(cashSessions)
    .where(and(eq(cashSessions.id, sessionId), eq(cashSessions.tenantId, tenantId)))
    .get();
  if (!session || session.status !== 'closed' || session.countedCents === null) return;

  const rows = tx
    .select({
      method: payments.method,
      amountCents: sql<number>`coalesce(sum(${payments.amountCents}), 0)`,
      tipCents: sql<number>`coalesce(sum(${payments.tipCents}), 0)`,
    })
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.cashSessionId, sessionId)))
    .groupBy(payments.method)
    .all();

  const cashRow = rows.find((row) => row.method === 'cash');
  const cashSalesCents = Number(cashRow?.amountCents ?? 0);
  const cashTipsCents = Number(cashRow?.tipCents ?? 0);
  const expectedCents = session.openingCents + cashSalesCents + cashTipsCents;
  const differenceCents = session.countedCents - expectedCents;

  tx.update(cashSessions)
    .set({ expectedCents, differenceCents, updatedAt: now() })
    .where(eq(cashSessions.id, sessionId))
    .run();
}

/**
 * Borra definitivamente una venta cobrada: pedido, ítems, comandas y pagos.
 * Devuelve el stock consumido y recalcula los turnos cerrados afectados.
 */
export function deleteSale(db: AppDatabase, tenantId: string, orderId: string): void {
  const order = db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
    .get();
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'El pedido no existe');
  if (order.status !== 'closed') {
    throw new HttpError(
      409,
      'ORDER_NOT_PAID',
      'Solo se puede borrar una venta cobrada; si la mesa está abierta, deshacé los pagos o cancelá el pedido',
    );
  }

  const salePayments = db
    .select({ id: payments.id, cashSessionId: payments.cashSessionId })
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.orderId, orderId)))
    .all();
  if (salePayments.length === 0) {
    throw new HttpError(409, 'ORDER_NOT_PAID', 'El pedido no tiene pagos registrados');
  }

  const sessionIds = [...new Set(salePayments.map((payment) => payment.cashSessionId))];

  db.transaction((tx) => {
    reverseSaleStock(tx, tenantId, orderId);

    tx.delete(payments)
      .where(and(eq(payments.tenantId, tenantId), eq(payments.orderId, orderId)))
      .run();

    const itemIds = tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)))
      .all()
      .map((item) => item.id);
    if (itemIds.length > 0) {
      tx.delete(orderItemModifiers)
        .where(
          and(
            eq(orderItemModifiers.tenantId, tenantId),
            inArray(orderItemModifiers.orderItemId, itemIds),
          ),
        )
        .run();
    }
    tx.delete(orderItems)
      .where(and(eq(orderItems.tenantId, tenantId), eq(orderItems.orderId, orderId)))
      .run();
    tx.delete(tickets)
      .where(and(eq(tickets.tenantId, tenantId), eq(tickets.orderId, orderId)))
      .run();
    tx.delete(orders)
      .where(and(eq(orders.id, orderId), eq(orders.tenantId, tenantId)))
      .run();

    for (const sessionId of sessionIds) {
      recalculateClosedSession(tx, tenantId, sessionId);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Caja                                                               */
/* ------------------------------------------------------------------ */

function buildCashSummary(
  db: AppDatabase,
  tenantId: string,
  session: typeof cashSessions.$inferSelect,
): CashSessionSummary {
  const openedBy = session.openedBy
    ? db.select({ name: users.name }).from(users).where(eq(users.id, session.openedBy)).get()
    : undefined;
  const closedBy = session.closedBy
    ? db.select({ name: users.name }).from(users).where(eq(users.id, session.closedBy)).get()
    : undefined;

  const rows = db
    .select({
      method: payments.method,
      amountCents: sql<number>`coalesce(sum(${payments.amountCents}), 0)`,
      tipCents: sql<number>`coalesce(sum(${payments.tipCents}), 0)`,
      count: sql<number>`count(*)`,
    })
    .from(payments)
    .where(and(eq(payments.tenantId, tenantId), eq(payments.cashSessionId, session.id)))
    .groupBy(payments.method)
    .all();

  const byMethod = new Map(rows.map((row) => [row.method, row]));
  const amount = (method: PaymentMethod) => Number(byMethod.get(method)?.amountCents ?? 0);
  const tips = (method: PaymentMethod) => Number(byMethod.get(method)?.tipCents ?? 0);

  const cashSalesCents = amount('cash');
  const cashTipsCents = tips('cash');
  const totalSalesCents = rows.reduce((total, row) => total + Number(row.amountCents), 0);
  const tipsCents = rows.reduce((total, row) => total + Number(row.tipCents), 0);

  return {
    id: session.id,
    status: session.status,
    openingCents: session.openingCents,
    openedAt: session.openedAt,
    openedByName: openedBy?.name ?? null,
    paymentsCount: rows.reduce((total, row) => total + Number(row.count), 0),
    cashSalesCents,
    cardSalesCents: amount('card'),
    transferSalesCents: amount('transfer'),
    qrSalesCents: amount('qr'),
    otherSalesCents: amount('other'),
    totalSalesCents,
    tipsCents,
    cashTipsCents,
    expectedCashCents: session.openingCents + cashSalesCents + cashTipsCents,
    countedCents: session.countedCents,
    differenceCents: session.differenceCents,
    closedAt: session.closedAt,
    closedByName: closedBy?.name ?? null,
    notes: session.notes,
  };
}

export function getOpenCashSession(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
): CashSessionSummary | null {
  const session = db
    .select()
    .from(cashSessions)
    .where(
      and(
        eq(cashSessions.tenantId, tenantId),
        eq(cashSessions.locationId, locationId),
        eq(cashSessions.status, 'open'),
      ),
    )
    .get();

  return session ? buildCashSummary(db, tenantId, session) : null;
}

export function listCashSessions(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  limit = 10,
): CashSessionSummary[] {
  const rows = db
    .select()
    .from(cashSessions)
    .where(and(eq(cashSessions.tenantId, tenantId), eq(cashSessions.locationId, locationId)))
    .orderBy(desc(cashSessions.openedAt))
    .limit(limit)
    .all();

  return rows.map((row) => buildCashSummary(db, tenantId, row));
}

/** Ventas de un turno agrupadas por mesa/pedido, con hora y medios de pago. */
export function listCashSessionSales(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  sessionId: string,
): CashSessionSale[] {
  const session = db
    .select()
    .from(cashSessions)
    .where(
      and(
        eq(cashSessions.id, sessionId),
        eq(cashSessions.tenantId, tenantId),
        eq(cashSessions.locationId, locationId),
      ),
    )
    .get();
  if (!session) {
    throw new HttpError(404, 'CASH_SESSION_NOT_FOUND', 'El turno de caja no existe');
  }

  const rows = db
    .select({
      payment: payments,
      tableName: tables.name,
      orderStatus: orders.status,
      guestCount: orders.guestCount,
      openedAt: orders.openedAt,
      createdByName: users.name,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .innerJoin(tables, eq(tables.id, orders.tableId))
    .leftJoin(users, eq(users.id, payments.createdBy))
    .where(and(eq(payments.tenantId, tenantId), eq(payments.cashSessionId, sessionId)))
    .orderBy(asc(payments.paidAt))
    .all();

  const byOrder = new Map<string, CashSessionSale>();
  for (const row of rows) {
    const payment = row.payment;
    const sale = byOrder.get(payment.orderId) ?? {
      orderId: payment.orderId,
      tableName: row.tableName,
      orderStatus: row.orderStatus,
      guestCount: row.guestCount,
      openedAt: row.openedAt,
      paidAt: payment.paidAt,
      paidCents: 0,
      tipCents: 0,
      methods: [],
      payments: [],
    };

    sale.paidCents += payment.amountCents;
    sale.tipCents += payment.tipCents;
    sale.paidAt = payment.paidAt;
    if (!sale.methods.includes(payment.method)) sale.methods.push(payment.method);
    sale.payments.push({
      id: payment.id,
      orderId: payment.orderId,
      method: payment.method,
      amountCents: payment.amountCents,
      tipCents: payment.tipCents,
      reference: payment.reference,
      paidAt: payment.paidAt,
      createdByName: row.createdByName ?? null,
    });
    byOrder.set(payment.orderId, sale);
  }

  return [...byOrder.values()].sort((a, b) => b.paidAt.localeCompare(a.paidAt));
}

export function openCashSession(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  input: OpenCashSessionInput,
  userId: string,
): CashSessionSummary {
  const existing = getOpenCashSession(db, tenantId, locationId);
  if (existing) {
    throw new HttpError(409, 'CASH_SESSION_OPEN', 'La caja ya está abierta');
  }

  const id = createId();
  db.insert(cashSessions)
    .values({
      id,
      tenantId,
      locationId,
      status: 'open',
      openingCents: input.openingCents,
      openedBy: userId,
      openedAt: now(),
    })
    .run();

  return buildCashSummary(
    db,
    tenantId,
    db.select().from(cashSessions).where(eq(cashSessions.id, id)).get()!,
  );
}

export function closeCashSession(
  db: AppDatabase,
  tenantId: string,
  locationId: string,
  input: CloseCashSessionInput,
  userId: string,
): CashSessionSummary {
  const session = requireOpenCashSession(db, tenantId, locationId);
  const summary = buildCashSummary(db, tenantId, session);
  const differenceCents = input.countedCents - summary.expectedCashCents;

  db.update(cashSessions)
    .set({
      status: 'closed',
      countedCents: input.countedCents,
      expectedCents: summary.expectedCashCents,
      differenceCents,
      closedBy: userId,
      closedAt: now(),
      notes: input.notes ?? null,
      updatedAt: now(),
    })
    .where(eq(cashSessions.id, session.id))
    .run();

  return buildCashSummary(
    db,
    tenantId,
    db.select().from(cashSessions).where(eq(cashSessions.id, session.id)).get()!,
  );
}
