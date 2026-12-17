import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raíz del monorepo (apps/api/src/config.ts -> ../../..). */
export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const envFile = path.join(repoRoot, '.env');
// En tests no se lee el .env del local real: cada test usa su base en memoria y el seed demo.
const isTest = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
if (!isTest && existsSync(envFile)) {
  loadEnvFile(envFile);
}

export const APP_VERSION = '0.1.0';

const DEV_JWT_SECRET = 'restmai-dev-secret-change-me';

function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET es obligatorio en producción');
  }
  return DEV_JWT_SECRET;
}

function readPort(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function readPositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  host: process.env.HOST?.trim() || '0.0.0.0',
  port: readPort(process.env.PORT, 3001),
  databasePath: process.env.DATABASE_PATH?.trim() || path.join(repoRoot, 'data', 'maiRest.db'),
  jwtSecret: resolveJwtSecret(),
  defaultTenantSlug: process.env.DEFAULT_TENANT_SLUG?.trim() || 'restmai-demo',
  logLevel: process.env.LOG_LEVEL?.trim() || 'info',
  /** Límite global de requests por minuto y por IP. */
  rateLimitMax: readPositiveInt(process.env.RATE_LIMIT_MAX, 300),
  /** Intentos de login por minuto y por IP (más estricto que el global). */
  loginRateLimitMax: readPositiveInt(process.env.LOGIN_RATE_LIMIT_MAX, 10),
  /** Backups automáticos del archivo SQLite con la API de backup. */
  backupDir: process.env.BACKUP_DIR?.trim() || path.join(repoRoot, 'data', 'backups'),
  backupIntervalMinutes: readPositiveInt(process.env.BACKUP_INTERVAL_MINUTES, 360),
  backupKeep: readPositiveInt(process.env.BACKUP_KEEP, 14),
  /** La API también sirve la web compilada (instalación en el local). */
  serveWeb: process.env.SERVE_WEB === 'true',
} as const;
