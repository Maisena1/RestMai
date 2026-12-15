import readline from 'node:readline/promises';
import { rm } from 'node:fs/promises';
import { config } from '../config';
import { closeDatabase, getDatabase, migrateDatabase } from './client';

/**
 * Borra todos los datos del local y deja la base vacía y migrada, lista para
 * npm run setup:first.
 *
 * Uso:
 *   npm run db:wipe                 (pide confirmación)
 *   npm run db:wipe -- --yes
 *   npm run db:wipe -- --backups    (borra también data/backups)
 */
const args = process.argv.slice(2);
const assumeYes = args.includes('--yes');
const withBackups = args.includes('--backups');

async function confirm(): Promise<boolean> {
  if (assumeYes) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      'Esto borra TODOS los datos del local (mesas, pedidos, pagos, usuarios). Escribí BORRAR para confirmar: ',
    );
    return answer.trim() === 'BORRAR';
  } finally {
    rl.close();
  }
}

if (!(await confirm())) {
  console.log('[db:wipe] Cancelado: no borré nada.');
  process.exit(0);
}

const targets = [config.databasePath, `${config.databasePath}-wal`, `${config.databasePath}-shm`];
await Promise.all(targets.map((target) => rm(target, { force: true })));

if (withBackups) {
  await rm(config.backupDir, { recursive: true, force: true });
  console.log(`[db:wipe] Backups borrados de ${config.backupDir}`);
}

// Deja la base creada y migrada, pero sin ningún dato.
const { db } = getDatabase();
migrateDatabase(db);
closeDatabase();

console.log(`[db:wipe] Base vacía en ${config.databasePath}`);
console.log('[db:wipe] Corré npm run setup:first para configurar el local.');
