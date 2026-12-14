import { and, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { type DashboardQuery, type DashboardSummary, type PaymentMethod } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import {
  cashSessions,
  ingredients,
  locations,
  orderItems,
  orders,
  payments,
  stockMovements,
  tables,
  tickets,
} from '../db/schema';
import { listIngredients } from './stock.repo';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Hora local del navegador a partir de un ISO UTC y su offset en minutos. */
function localHour(iso: string, tzOffsetMinutes: number): number {
  return new Date(new Date(iso).getTime() - tzOffsetMinutes * 60_000).getUTCHours();
}

function sumByMethod(
  rows: ReadonlyArray<{ method: PaymentMethod; amountCents: number }>,
): Array<{ method: PaymentMethod; amountCents: number }> {
  const map = new Map<PaymentMethod, number>();
  for (const row of rows) map.set(row.method, (map.get(row.method) ?? 0) + row.amountCents);
  return [...map.entries()]
    .map(([method, amountCents]) => ({ method, amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents);
}

export function getDashboard(
  db: AppDatabase,
  tenantId: string,
  query: DashboardQuery,
): DashboardSummary {
  const { from, to, tzOffsetMinutes } = query;

  const paymentRows = db
    .select({
      method: payments.method,
      amountCents: payments.amountCents,
      tipCents: payments.tipCents,
      paidAt: payments.paidAt,
      orderId: payments.orderId,
    })
    .from(payments)
    .where(
      and(eq(payments.tenantId, tenantId), gte(payments.paidAt, from), lt(payments.paidAt, to)),
    )
    .all();

  const salesCents = paymentRows.reduce((total, row) => total + row.amountCents, 0);
  const tipsCents = paymentRows.reduce((total, row) => total + row.tipCents, 0);
  const ticketsCount = new Set(paymentRows.map((row) => row.orderId)).size;

  const salesByHour = Array.from({ length: 24 }, () => 0);
  for (const row of paymentRows) {
    salesByHour[localHour(row.paidAt, tzOffsetMinutes)]! += row.amountCents;
  }

  const previousFrom = new Date(new Date(from).getTime() - 7 * DAY_MS).toISOString();
  const previousTo = new Date(new Date(to).getTime() - 7 * DAY_MS).toISOString();
  const previousSales = db
    .select({ total: sql<number>`coalesce(sum(${payments.amountCents}), 0)` })
    .from(payments)
    .where(
      and(
        eq(payments.tenantId, tenantId),
        gte(payments.paidAt, previousFrom),
        lt(payments.paidAt, previousTo),
      ),
    )
    .get()!.total;
  const previousWeekSalesCents = Number(previousSales);

  const occupiedTables = db
    .select({ count: sql<number>`count(*)` })
    .from(orders)
    .where(and(eq(orders.tenantId, tenantId), eq(orders.status, 'open')))
    .get()!.count;
  const tablesCount = db
    .select({ count: sql<number>`count(*)` })
    .from(tables)
    .where(eq(tables.tenantId, tenantId))
    .get()!.count;

  const kitchenRow = db
    .select({
      average: sql<
        number | null
      >`avg((julianday(${tickets.readyAt}) - julianday(${tickets.sentAt})) * 1440)`,
    })
    .from(tickets)
    .where(
      and(
        eq(tickets.tenantId, tenantId),
        gte(tickets.sentAt, from),
        lt(tickets.sentAt, to),
        sql`${tickets.readyAt} is not null`,
      ),
    )
    .get();
  const averageKitchenMinutes =
    kitchenRow?.average == null ? null : Math.round(Number(kitchenRow.average) * 10) / 10;

  const topRows = db
    .select({
      productId: orderItems.productId,
      name: orderItems.productName,
      quantity: sql<number>`sum(${orderItems.quantity})`,
      totalCents: sql<number>`sum(${orderItems.unitPriceCents} * ${orderItems.quantity})`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        ne(orderItems.status, 'cancelled'),
        gte(orders.closedAt, from),
        lt(orders.closedAt, to),
      ),
    )
    .groupBy(orderItems.productId, orderItems.productName)
    .orderBy(desc(sql`sum(${orderItems.quantity})`))
    .limit(5)
    .all();

  /* --------------------------- Alertas --------------------------- */

  const lowStock = listIngredients(db, tenantId)
    .filter((ingredient) => ingredient.lowStock)
    .map((ingredient) => ({
      id: ingredient.id,
      name: ingredient.name,
      unit: ingredient.unit,
      stockQty: ingredient.stockQty,
      minQty: ingredient.minQty,
      suggestedQty: ingredient.suggestedQty,
    }));

  const delayedMinutes = new Map<string, number>();
  const delayedRows = db
    .select({
      tableId: tables.id,
      tableName: tables.name,
      sentAt: tickets.sentAt,
      targetMinutes: locations.prepTargetMinutes,
    })
    .from(tickets)
    .innerJoin(orders, eq(orders.id, tickets.orderId))
    .innerJoin(tables, eq(tables.id, tickets.tableId))
    .innerJoin(locations, eq(locations.id, orders.locationId))
    .where(
      and(
        eq(tickets.tenantId, tenantId),
        eq(orders.status, 'open'),
        sql`${tickets.status} in ('pending', 'in_progress')`,
      ),
    )
    .all();
  for (const row of delayedRows) {
    const elapsed = Math.floor((Date.now() - new Date(row.sentAt).getTime()) / 60_000);
    const late = elapsed - row.targetMinutes;
    if (late <= 0) continue;
    const current = delayedMinutes.get(`${row.tableId}|${row.tableName}`) ?? 0;
    delayedMinutes.set(`${row.tableId}|${row.tableName}`, Math.max(current, late));
  }
  const delayedTables = [...delayedMinutes.entries()].map(([key, minutesLate]) => {
    const [id, name] = key.split('|');
    return { id: id!, name: name!, minutesLate };
  });

  // Merma anómala: en los últimos 7 días la merma supera el 15% de lo consumido.
  const wasteCutoff = new Date(Date.now() - 7 * DAY_MS).toISOString();
  const wasteRows = db
    .select({
      ingredientId: stockMovements.ingredientId,
      name: ingredients.name,
      unit: ingredients.unit,
      wasteQty: sql<number>`coalesce(sum(case when ${stockMovements.kind} = 'waste' then -${stockMovements.quantityDelta} else 0 end), 0)`,
      consumedQty: sql<number>`coalesce(sum(case when ${stockMovements.kind} in ('sale', 'waste') then -${stockMovements.quantityDelta} else 0 end), 0)`,
    })
    .from(stockMovements)
    .innerJoin(ingredients, eq(ingredients.id, stockMovements.ingredientId))
    .where(and(eq(stockMovements.tenantId, tenantId), gte(stockMovements.createdAt, wasteCutoff)))
    .groupBy(stockMovements.ingredientId, ingredients.name, ingredients.unit)
    .all();
  const wasteAnomalies = wasteRows
    .map((row) => ({
      ingredientId: row.ingredientId,
      name: row.name,
      unit: row.unit,
      wasteQty: Number(row.wasteQty),
      consumedQty: Number(row.consumedQty),
    }))
    .filter(
      (row) =>
        row.wasteQty > 0 && (row.consumedQty === 0 || row.wasteQty * 100 >= row.consumedQty * 15),
    );

  const cashCutoff = new Date(Date.now() - 7 * DAY_MS).toISOString();
  const cashDifferences = db
    .select({
      sessionId: cashSessions.id,
      openedAt: cashSessions.openedAt,
      differenceCents: cashSessions.differenceCents,
    })
    .from(cashSessions)
    .where(
      and(
        eq(cashSessions.tenantId, tenantId),
        eq(cashSessions.status, 'closed'),
        ne(cashSessions.differenceCents, 0),
        gte(cashSessions.closedAt, cashCutoff),
      ),
    )
    .all()
    .map((row) => ({
      sessionId: row.sessionId,
      openedAt: row.openedAt,
      differenceCents: Number(row.differenceCents),
    }));

  return {
    from,
    to,
    salesCents,
    tipsCents,
    paymentsCount: paymentRows.length,
    ticketsCount,
    averageTicketCents: ticketsCount === 0 ? 0 : Math.round(salesCents / ticketsCount),
    occupiedTables: Number(occupiedTables),
    tablesCount: Number(tablesCount),
    averageKitchenMinutes,
    salesByMethod: sumByMethod(paymentRows),
    salesByHour,
    previousWeekSalesCents,
    previousWeekDeltaPercent:
      previousWeekSalesCents === 0
        ? null
        : Math.round(((salesCents - previousWeekSalesCents) / previousWeekSalesCents) * 1000) / 10,
    topProducts: topRows.map((row) => ({
      productId: row.productId,
      name: row.name,
      quantity: Number(row.quantity),
      totalCents: Number(row.totalCents),
    })),
    alerts: {
      lowStock,
      delayedTables,
      wasteAnomalies,
      cashDifferences,
    },
  };
}
