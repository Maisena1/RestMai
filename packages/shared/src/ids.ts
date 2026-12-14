export interface IdOptions {
  /** Prefijo opcional para identificar el origen en logs. No forma parte del UUID. */
  prefix?: string;
}

/**
 * Genera un UUID v4. En el navegador usa Web Crypto; en Node, crypto global.
 * Todos los IDs del sistema se generan en el cliente para permitir altas offline.
 */
export function createId(_options: IdOptions = {}): string {
  return globalThis.crypto.randomUUID();
}
