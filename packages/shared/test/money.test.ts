import { describe, expect, it } from 'vitest';
import { assertCents, formatCents, multiplyCents, pesosToCents, sumCents } from '../src/money';

describe('money', () => {
  it('suma centavos enteros', () => {
    expect(sumCents([100, 250, 1])).toBe(351);
  });

  it('rechaza floats', () => {
    expect(() => assertCents(10.5)).toThrow(/entero de centavos/);
    expect(() => sumCents([100, 0.25])).toThrow();
  });

  it('multiplica precio por cantidad sin floats', () => {
    expect(multiplyCents(1999, 3)).toBe(5997);
    expect(() => multiplyCents(1999, 1.5)).toThrow();
  });

  it('convierte pesos a centavos sin errores de punto flotante', () => {
    expect(pesosToCents('1234,56')).toBe(123456);
    expect(pesosToCents('0,1')).toBe(10);
    expect(pesosToCents(19.99)).toBe(1999);
  });

  it('formatea en moneda argentina', () => {
    const formatted = formatCents(123456);
    expect(formatted).toContain('1.234,56');
  });
});
