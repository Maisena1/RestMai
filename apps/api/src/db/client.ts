import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { config } from '../config';
import * as schema from './schema';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseConnection {
  sqlite: Database.Database;
  db: AppDatabase;
}

/**
 * Abre (o crea) la base SQLite con los PRAGMAs del proyecto:
 * - WAL para lecturas concurrentes y escrituras más rápidas.
 * - foreign_keys ON para integridad referencial.
 * - busy_timeout para tolerar bloqueos cortos (SQLite tiene un solo escritor).
 */
export function createDatabase(filename: string): DatabaseConnection {
  if (filename !== ':memory:') {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
  }

  const sqlite = new Database(filename);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

let singleton: DatabaseConnection | null = null;

/** Conexión única de la API. Un solo proceso escribe la base. */
export function getDatabase(): DatabaseConnection {
  if (!singleton) {
    singleton = createDatabase(config.databasePath);
  }
  return singleton;
}

/** Aplica las migraciones versionadas de `apps/api/drizzle`. */
export function migrateDatabase(db: AppDatabase): void {
  const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url));
  migrate(db, { migrationsFolder });
}

export function closeDatabase(): void {
  if (singleton) {
    singleton.sqlite.close();
    singleton = null;
  }
}
