import { z } from 'zod';
import type { PaymentMethod } from './contracts';
import type { IngredientUnit } from './stock';

/* ------------------------------------------------------------------ */
/* Dashboard del dueño (Fase 7)                                       */
/* ------------------------------------------------------------------ */

export interface DashboardLowStockAlert {
  id: string;
  name: string;
  unit: IngredientUnit;
  stockQty: number;
  minQty: number;
  suggestedQty: number;
}

export interface DashboardDelayedTableAlert {
  id: string;
  name: string;
  /** Minutos de la comanda más vieja por encima del objetivo. */
  minutesLate: number;
}

export interface DashboardWasteAlert {
  ingredientId: string;
  name: string;
  unit: IngredientUnit;
  wasteQty: number;
  consumedQty: number;
}

export interface DashboardCashAlert {
  sessionId: string;
  openedAt: string;
  differenceCents: number;
}

export interface DashboardTopProduct {
  productId: string;
  name: string;
  quantity: number;
  totalCents: number;
}

export interface DashboardSummary {
  from: string;
  to: string;
  /** Ventas registradas por pagos en el rango. */
  salesCents: number;
  tipsCents: number;
  paymentsCount: number;
  /** Mesas cobradas (pedidos distintos con pagos). */
  ticketsCount: number;
  averageTicketCents: number;
  occupiedTables: number;
  tablesCount: number;
  /** Promedio de minutos entre envío y "lista" de las comandas del rango. */
  averageKitchenMinutes: number | null;
  salesByMethod: Array<{ method: PaymentMethod; amountCents: number }>;
  /** 24 posiciones, hora local del navegador que pidió el resumen. */
  salesByHour: number[];
  previousWeekSalesCents: number;
  /** Variación porcentual contra el mismo día de la semana anterior (null si no había ventas). */
  previousWeekDeltaPercent: number | null;
  topProducts: DashboardTopProduct[];
  alerts: {
    lowStock: DashboardLowStockAlert[];
    delayedTables: DashboardDelayedTableAlert[];
    wasteAnomalies: DashboardWasteAlert[];
    cashDifferences: DashboardCashAlert[];
  };
}

export const dashboardQuerySchema = z.object({
  /** Inicio del día local, en ISO UTC. */
  from: z.iso.datetime(),
  /** Fin del día local, en ISO UTC. */
  to: z.iso.datetime(),
  /** Date.getTimezoneOffset() del navegador (minutos). */
  tzOffsetMinutes: z.coerce.number().int().min(-840).max(840).default(0),
});

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
