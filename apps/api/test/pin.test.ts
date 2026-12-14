import { describe, expect, it } from 'vitest';
import { hashPin, verifyPin } from '../src/auth/pin';

describe('PIN', () => {
  it('hashea y verifica un PIN', () => {
    const { hash, salt } = hashPin('1234');
    expect(hash).not.toContain('1234');
    expect(hash).toHaveLength(128);
    expect(verifyPin('1234', hash, salt)).toBe(true);
  });

  it('rechaza un PIN incorrecto', () => {
    const { hash, salt } = hashPin('1234');
    expect(verifyPin('4321', hash, salt)).toBe(false);
  });

  it('usa una sal distinta para el mismo PIN', () => {
    const first = hashPin('1234');
    const second = hashPin('1234');
    expect(first.salt).not.toBe(second.salt);
    expect(first.hash).not.toBe(second.hash);
  });

  it('rechaza formatos inválidos', () => {
    expect(() => hashPin('12')).toThrow();
    expect(() => hashPin('abcd')).toThrow();
    expect(verifyPin('12', 'x', 'y')).toBe(false);
  });
});
