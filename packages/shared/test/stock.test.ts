import { describe, expect, it } from 'vitest';
import { suggestedRestockQty } from '../src/stock';

describe('reposición sugerida de stock', () => {
  it('cubre una semana según el consumo de los últimos 14 días', () => {
    // 1.400 consumidas en 14 días = 100/día = 700 por semana.
    expect(suggestedRestockQty({ stockQty: 100, minQty: 50, consumed14d: 1400 })).toBe(600);
  });

  it('usa el mínimo cuando no hay ventas', () => {
    expect(suggestedRestockQty({ stockQty: 5, minQty: 10, consumed14d: 0 })).toBe(5);
  });

  it('no sugiere nada si el stock ya cubre la semana y el mínimo', () => {
    expect(suggestedRestockQty({ stockQty: 700, minQty: 50, consumed14d: 140 })).toBe(0);
  });

  it('redondea el promedio semanal hacia arriba', () => {
    // 100 en 14 días ≈ 50 por semana → con stock 0 sugiere 50.
    expect(suggestedRestockQty({ stockQty: 0, minQty: 0, consumed14d: 100 })).toBe(50);
  });
});
