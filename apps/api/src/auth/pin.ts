import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LENGTH = 64;

export interface PinHash {
  hash: string;
  salt: string;
}

/**
 * Hashea un PIN de 4 dígitos con scrypt y sal aleatoria.
 * El PIN en claro nunca se persiste ni se loguea.
 */
export function hashPin(pin: string): PinHash {
  if (!/^\d{4}$/.test(pin)) {
    throw new Error('El PIN debe tener exactamente 4 dígitos');
  }
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pin, salt, KEY_LENGTH).toString('hex');
  return { hash, salt };
}

export function verifyPin(pin: string, storedHash: string, salt: string): boolean {
  if (!/^\d{4}$/.test(pin)) {
    return false;
  }
  const stored = Buffer.from(storedHash, 'hex');
  if (stored.length !== KEY_LENGTH) {
    return false;
  }
  const candidate = scryptSync(pin, salt, KEY_LENGTH);
  return timingSafeEqual(candidate, stored);
}
