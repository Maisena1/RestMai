import { describe, expect, it } from 'vitest';
import { calculateLineTotal, calculateOrderTotals } from '../src/totals';

describe('calculateLineTotal', () => {
  it('suma modificadores con precio y multiplica por cantidad', () => {
    expect(
      calculateLineTotal({
        unitPriceCents: 100000,
        quantity: 2,
        modifiers: [{ priceCents: 5000 }, { priceCents: 0 }],
      }),
    ).toBe(210000);
  });

  it('aplica descuento de línea', () => {
    expect(calculateLineTotal({ unitPriceCents: 50000, quantity: 1, discountCents: 5000 })).toBe(
      45000,
    );
  });

  it('no permite descuentos mayores a la línea', () => {
    expect(() =>
      calculateLineTotal({ unitPriceCents: 1000, quantity: 1, discountCents: 1001 }),
    ).toThrow(/no puede superar/);
  });
});

describe('calculateOrderTotals', () => {
  it('calcula subtotal, propina y total de un pedido', () => {
    const totals = calculateOrderTotals(
      [
        { unitPriceCents: 850000, quantity: 2 },
        {
          unitPriceCents: 750000,
          quantity: 1,
          modifiers: [{ priceCents: 120000 }],
        },
      ],
      { tipCents: 200000, discountCents: 50000 },
    );

    expect(totals.subtotalCents).toBe(2570000);
    expect(totals.discountCents).toBe(50000);
    expect(totals.tipCents).toBe(200000);
    expect(totals.totalCents).toBe(2720000);
  });

  it('un pedido vacío da total cero', () => {
    expect(calculateOrderTotals([])).toEqual({
      subtotalCents: 0,
      discountCents: 0,
      tipCents: 0,
      totalCents: 0,
    });
  });

  it('no permite descuentos globales mayores al subtotal', () => {
    expect(() =>
      calculateOrderTotals([{ unitPriceCents: 1000, quantity: 1 }], { discountCents: 1001 }),
    ).toThrow(/no puede superar el subtotal/);
  });

  it('mantiene la invariante total = subtotal - descuento + propina', () => {
    const totals = calculateOrderTotals(
      [
        { unitPriceCents: 333333, quantity: 3 },
        { unitPriceCents: 999999, quantity: 1 },
      ],
      { discountCents: 12345, tipCents: 67890 },
    );
    expect(totals.totalCents).toBe(totals.subtotalCents - totals.discountCents + totals.tipCents);
  });
});
