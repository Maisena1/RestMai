import { describe, expect, it } from 'vitest';
import { splitByItems, splitEvenly } from '../src/payments';

describe('splitEvenly', () => {
  it('reparte centavos sobrantes sin perder plata', () => {
    const split = splitEvenly(10000, 3);
    expect(split.amountsCents).toEqual([3334, 3333, 3333]);
    expect(split.amountsCents.reduce((a, b) => a + b, 0)).toBe(10000);
  });

  it('divide exacto cuando es divisible', () => {
    expect(splitEvenly(9000, 3).amountsCents).toEqual([3000, 3000, 3000]);
  });

  it('rechaza partes inválidas', () => {
    expect(() => splitEvenly(1000, 0)).toThrow();
    expect(() => splitEvenly(-1, 2)).toThrow();
  });
});

describe('splitByItems', () => {
  it('asigna los ítems a cada grupo y reparte el sobrante', () => {
    const amounts = splitByItems([5000, 3000, 2000], [[0, 1], [2]]);
    expect(amounts).toEqual([8000, 2000]);
  });

  it('lanza si se referencia un ítem inexistente', () => {
    expect(() => splitByItems([1000], [[5]])).toThrow(/Ítem inexistente/);
  });

  it('lanza si no hay grupos', () => {
    expect(() => splitByItems([1000], [])).toThrow();
  });
});
