import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseConnection } from './client';

/**
 * Backups del archivo SQLite con la API de backup de better-sqlite3.
 *
 * Nunca se copia el archivo en caliente: la API hace una copia consistente
 * aunque haya escrituras en curso (WAL incluido).
 */

export interface BackupOptions {
  dir: string;
  /** Cuántos backups conservar (los más nuevos). */
  keep?: number;
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
}

export function pruneBackups(dir: string, keep: number): void {
  if (!fs.existsSync(dir)) return;
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.db'))
    .map((name) => ({ name, time: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.time - a.time);

  for (const file of files.slice(Math.max(0, keep))) {
    fs.unlinkSync(path.join(dir, file.name));
  }
}

export async function backupDatabase(
  connection: DatabaseConnection,
  options: BackupOptions,
): Promise<string> {
  fs.mkdirSync(options.dir, { recursive: true });
  const destination = path.join(options.dir, `maiRest-${timestamp()}.db`);
  await connection.sqlite.backup(destination);
  pruneBackups(options.dir, options.keep ?? 14);
  return destination;
}

/**
 * Corre un backup al arrancar y después cada `intervalMinutes`.
 * Devuelve la función para frenarlo al apagar la API.
 */
export function startBackupScheduler(
  connection: DatabaseConnection,
  options: BackupOptions & { intervalMinutes: number; log?: (message: string) => void },
): () => void {
  const log = options.log ?? (() => {});

  const run = (): void => {
    backupDatabase(connection, options)
      .then((file) => log(`Backup de la base: ${file}`))
      .catch((error: unknown) => {
        log(`Falló el backup: ${error instanceof Error ? error.message : String(error)}`);
      });
  };

  run();
  const timer = setInterval(run, options.intervalMinutes * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
