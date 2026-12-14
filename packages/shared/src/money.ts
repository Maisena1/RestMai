/**
 * Utilidades de dinero.
 *
 * Regla del proyecto: TODO el dinero se guarda y se calcula como enteros en
 * centavos. Nunca floats. Estas funciones son la única fuente de verdad para
 * formatear y sumar importes, tanto en el cliente como en el servidor.
 */

export type Cents = number;

/** Moneda por defecto del sistema. */
export const DEFAULT_CURRENCY = 'ARS';
export const DEFAULT_LOCALE = 'es-AR';

/**
 * Verifica que un valor sea un entero seguro de centavos.
 * Lanza un error si no lo es para atrapar bugs temprano.
 */
export function assertCents(value: number, label = 'importe'): asserts value is Cents {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${label} debe ser un entero de centavos, se recibió: ${value}`);
  }
}

/** Suma importes en centavos validando cada uno. */
export function sumCents(values: readonly number[]): Cents {
  let total = 0;
  for (const value of values) {
    assertCents(value);
    total += value;
  }
  assertCents(total);
  return total;
}

/** Multiplica un precio unitario por una cantidad entera no negativa. */
export function multiplyCents(unitPriceCents: Cents, quantity: number): Cents {
  assertCents(unitPriceCents, 'precio unitario');
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new Error(`La cantidad debe ser un entero no negativo, se recibió: ${quantity}`);
  }
  const total = unitPriceCents * quantity;
  assertCents(total, 'total de la línea');
  return total;
}

/**
 * Formatea centavos como moneda local. Ejemplo: 123456 -> "$ 1.234,56".
 * No se usa para persistir: solo para mostrar.
 */
export function formatCents(
  cents: Cents,
  options: { locale?: string; currency?: string } = {},
): string {
  assertCents(cents);
  const { locale = DEFAULT_LOCALE, currency = DEFAULT_CURRENCY } = options;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Convierte pesos (entrada humana) a centavos enteros, sin errores de float. */
export function pesosToCents(pesos: number | string): Cents {
  const normalized = typeof pesos === 'string' ? pesos.replace(',', '.').trim() : pesos;
  const value = typeof normalized === 'string' ? Number(normalized) : normalized;
  if (!Number.isFinite(value)) {
    throw new Error(`Importe inválido: ${pesos}`);
  }
  const cents = Math.round(value * 100);
  assertCents(cents);
  return cents;
}
