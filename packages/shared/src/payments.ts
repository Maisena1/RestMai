export interface PaymentSplitInput {
  totalCents: number;
  /** Cantidad de partes iguales en las que se divide la cuenta. */
  parts: number;
}

export interface PaymentSplit {
  /** Monto base de cada parte (redondeado hacia abajo). */
  baseCents: number;
  /** Centavos sobrantes por redondeo; se reparten de a uno. */
  remainderCents: number;
  /** Montos exactos por parte. La suma SIEMPRE da `totalCents`. */
  amountsCents: number[];
}

/**
 * Divide una cuenta en partes iguales sin perder centavos.
 * Ejemplo: 10.000 centavos en 3 partes -> [3334, 3333, 3333].
 */
export function splitEvenly(totalCents: number, parts: number): PaymentSplit {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new Error(`Total inválido: ${totalCents}`);
  }
  if (!Number.isSafeInteger(parts) || parts < 1) {
    throw new Error(`La cantidad de partes debe ser un entero positivo: ${parts}`);
  }

  const baseCents = Math.floor(totalCents / parts);
  const remainderCents = totalCents % parts;
  const amountsCents = Array.from(
    { length: parts },
    (_, index) => baseCents + (index < remainderCents ? 1 : 0),
  );

  return { baseCents, remainderCents, amountsCents };
}

/**
 * Divide una cuenta según los ítems elegidos por cada comensal.
 * Los centavos que sobran por redondeo se asignan a la primera parte.
 */
export function splitByItems(
  itemTotalsCents: readonly number[],
  groups: readonly (readonly number[])[],
): number[] {
  if (groups.length === 0) {
    throw new Error('Debe haber al menos un grupo de pago');
  }
  const total = itemTotalsCents.reduce((acc, value) => acc + value, 0);
  if (total < 0) {
    throw new Error('Los totales de ítems no pueden ser negativos');
  }

  const amounts = groups.map((itemIndexes) =>
    itemIndexes.reduce((acc, index) => {
      const value = itemTotalsCents[index];
      if (value === undefined) {
        throw new Error(`Ítem inexistente en la división: ${index}`);
      }
      return acc + value;
    }, 0),
  );

  const assigned = amounts.reduce((acc, value) => acc + value, 0);
  const remainder = total - assigned;
  if (remainder < 0) {
    throw new Error('La división por ítems asigna más que el total de la cuenta');
  }
  if (remainder > 0) {
    amounts[0] = (amounts[0] ?? 0) + remainder;
  }
  return amounts;
}
