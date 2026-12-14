import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Raíz del monorepo (apps/api/src/config.ts -> ../../..). */
export const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

const envFile = path.join(repoRoot, '.env');
if (existsSync(envFile)) {
  loadEnvFile(envFile);
}

export const APP_VERSION = '0.1.0';

function readPort(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  host: process.env.HOST?.trim() || '0.0.0.0',
  port: readPort(process.env.PORT, 3001),
  databasePath: process.env.DATABASE_PATH?.trim() || path.join(repoRoot, 'data', 'maiRest.db'),
} as const;
