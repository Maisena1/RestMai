import { multiplyCents, sumCents, type Cents } from './money';

export interface ModifierTotalInput {
  priceCents: Cents;
}

export interface OrderItemTotalInput {
  unitPriceCents: Cents;
  quantity: number;
  modifiers?: readonly ModifierTotalInput[];
  /** Descuento manual aplicado a la línea, en centavos. */
  discountCents?: Cents;
}

export interface OrderTotals {
  /** Suma de líneas con modificadores, antes de descuentos. */
  subtotalCents: Cents;
  discountCents: Cents;
  tipCents: Cents;
  /** Total a cobrar: subtotal - descuentos + propina. */
  totalCents: Cents;
}

export interface OrderTotalsOptions {
  discountCents?: Cents;
  tipCents?: Cents;
}

/**
 * Calcula el total de una línea: (precio base + modificadores) × cantidad,
 * menos el descuento de la línea. Los modificadores pueden tener precio 0.
 */
export function calculateLineTotal(item: OrderItemTotalInput): Cents {
  const modifiersTotal = sumCents((item.modifiers ?? []).map((modifier) => modifier.priceCents));
  const unitTotal = item.unitPriceCents + modifiersTotal;
  const gross = multiplyCents(unitTotal, item.quantity);
  const discount = item.discountCents ?? 0;
  if (discount < 0) {
    throw new Error('El descuento de la línea no puede ser negativo');
  }
  if (discount > gross) {
    throw new Error('El descuento de la línea no puede superar el total de la línea');
  }
  return gross - discount;
}

/**
 * Calcula subtotal, descuentos, propina y total de un pedido.
 * Única fuente de verdad: la usan el cliente y el servidor.
 */
export function calculateOrderTotals(
  items: readonly OrderItemTotalInput[],
  options: OrderTotalsOptions = {},
): OrderTotals {
  const lineTotals = items.map(calculateLineTotal);
  const subtotalCents = sumCents(lineTotals);

  const discountCents = options.discountCents ?? 0;
  const tipCents = options.tipCents ?? 0;
  if (discountCents < 0) {
    throw new Error('El descuento no puede ser negativo');
  }
  if (tipCents < 0) {
    throw new Error('La propina no puede ser negativa');
  }
  if (discountCents > subtotalCents) {
    throw new Error('El descuento no puede superar el subtotal');
  }

  const totalCents = subtotalCents - discountCents + tipCents;
  return { subtotalCents, discountCents, tipCents, totalCents };
}
