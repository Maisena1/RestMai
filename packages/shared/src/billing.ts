import { z } from 'zod';
import { centsSchema, paymentMethodSchema, type PaymentMethod } from './contracts';
import { assertCents, sumCents, type Cents } from './money';

/* ------------------------------------------------------------------ */
/* Modelos de respuesta                                                */
/* ------------------------------------------------------------------ */

export type CashSessionStatus = 'open' | 'closed';

/** Pago registrado contra un pedido. Puede haber varios por mesa (pago mixto). */
export interface Payment {
  id: string;
  orderId: string;
  method: PaymentMethod;
  amountCents: Cents;
  tipCents: Cents;
  reference: string | null;
  paidAt: string;
  createdByName: string | null;
}

export interface BillLine {
  id: string;
  productName: string;
  quantity: number;
  unitPriceCents: Cents;
  totalCents: Cents;
  status: string;
  modifiers: string[];
}

export interface BillSummary {
  orderId: string;
  /** Nombre del restaurante/cafetería configurado en el local. */
  locationName: string;
  tableName: string;
  guestCount: number;
  openedAt: string;
  orderStatus: string;
  subtotalCents: Cents;
  totalCents: Cents;
  paidCents: Cents;
  tipCents: Cents;
  dueCents: Cents;
  lines: BillLine[];
  payments: Payment[];
}

export interface CashSessionSummary {
  id: string;
  status: CashSessionStatus;
  openingCents: Cents;
  openedAt: string;
  openedByName: string | null;
  paymentsCount: number;
  /** Ventas por método (sin propina). */
  cashSalesCents: Cents;
  cardSalesCents: Cents;
  transferSalesCents: Cents;
  qrSalesCents: Cents;
  otherSalesCents: Cents;
  totalSalesCents: Cents;
  tipsCents: Cents;
  cashTipsCents: Cents;
  /** Efectivo que debería haber en la caja: apertura + ventas y propinas en efectivo. */
  expectedCashCents: Cents;
  countedCents: Cents | null;
  differenceCents: Cents | null;
  closedAt: string | null;
  closedByName: string | null;
  notes: string | null;
}

/** Una mesa cobrada dentro de un turno de caja (para el detalle y la reimpresión). */
export interface CashSessionSale {
  orderId: string;
  tableName: string;
  orderStatus: string;
  guestCount: number;
  openedAt: string;
  /** Hora del último pago de la mesa. */
  paidAt: string;
  paidCents: Cents;
  tipCents: Cents;
  methods: PaymentMethod[];
  payments: Payment[];
}

/** Etiquetas de medios de pago compartidas por la web. */
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  qr: 'QR',
  other: 'Otro',
};

/* ------------------------------------------------------------------ */
/* Cálculos de cobro                                                   */
/* ------------------------------------------------------------------ */

/** Propina sugerida a partir de un porcentaje del subtotal (redondeada al centavo). */
export function tipFromPercent(baseCents: Cents, percent: number): Cents {
  assertCents(baseCents, 'base de propina');
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new Error(`Porcentaje de propina inválido: ${percent}`);
  }
  const tip = Math.round((baseCents * percent) / 100);
  assertCents(tip, 'propina');
  return tip;
}

/** Vuelto: lo que sobra cuando el cliente paga de más. Nunca negativo. */
export function changeCents(paidCents: Cents, totalCents: Cents): Cents {
  assertCents(paidCents, 'importe pagado');
  assertCents(totalCents, 'total');
  return Math.max(0, paidCents - totalCents);
}

/**
 * Aplica una lista de pagos a un total y devuelve cuánto falta cubrir.
 * La propina no cubre la cuenta: se registra aparte.
 */
export function dueAfterPayments(
  totalCents: Cents,
  payments: readonly { amountCents: Cents }[],
): Cents {
  const paid = sumCents(payments.map((payment) => payment.amountCents));
  return Math.max(0, totalCents - paid);
}

/* ------------------------------------------------------------------ */
/* Validaciones de entrada                                             */
/* ------------------------------------------------------------------ */

export const registerPaymentSchema = z.object({
  method: paymentMethodSchema,
  amountCents: centsSchema.positive(),
  tipCents: centsSchema.default(0),
  reference: z.string().trim().max(80).nullable().optional(),
});

export const openCashSessionSchema = z.object({
  openingCents: centsSchema,
});

export const closeCashSessionSchema = z.object({
  countedCents: centsSchema,
  notes: z.string().trim().max(300).nullable().optional(),
});

export const paymentParamsSchema = z.object({ id: z.uuid(), paymentId: z.uuid() });

export type RegisterPaymentInput = z.infer<typeof registerPaymentSchema>;
export type OpenCashSessionInput = z.infer<typeof openCashSessionSchema>;
export type CloseCashSessionInput = z.infer<typeof closeCashSessionSchema>;
