import { describe, expect, it } from 'vitest';
import { changeCents, dueAfterPayments, tipFromPercent } from '../src/billing';
import { splitEvenly, splitByItems } from '../src/payments';

describe('cálculos de cobro', () => {
  it('calcula la propina por porcentaje sin floats', () => {
    expect(tipFromPercent(10000, 10)).toBe(1000);
    expect(tipFromPercent(12345, 10)).toBe(1235); // 1234.5 redondea a 1235
    expect(tipFromPercent(999, 0)).toBe(0);
    expect(() => tipFromPercent(1000, -5)).toThrow();
    expect(() => tipFromPercent(1000, 101)).toThrow();
  });

  it('calcula el vuelto sin negativos', () => {
    expect(changeCents(15000, 12300)).toBe(2700);
    expect(changeCents(1000, 12300)).toBe(0);
  });

  it('calcula lo que falta cubrir después de varios pagos', () => {
    expect(dueAfterPayments(10000, [{ amountCents: 4000 }, { amountCents: 3000 }])).toBe(3000);
    expect(dueAfterPayments(10000, [{ amountCents: 6000 }, { amountCents: 4000 }])).toBe(0);
    expect(dueAfterPayments(10000, [{ amountCents: 12000 }])).toBe(0);
  });
});

describe('división de la cuenta', () => {
  it('reparte en partes iguales sin perder centavos', () => {
    const split = splitEvenly(10000, 3);
    expect(split.amountsCents).toEqual([3334, 3333, 3333]);
    expect(split.amountsCents.reduce((total, value) => total + value, 0)).toBe(10000);
  });

  it('asigna los ítems elegidos y el sobrante a la primera parte', () => {
    const itemTotals = [2500, 1800, 3200];
    const parts = splitByItems(itemTotals, [[0, 1], [2]]);
    expect(parts).toEqual([4300, 3200]);
  });
});
