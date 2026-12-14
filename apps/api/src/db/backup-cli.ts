import { config } from '../config';
import { backupDatabase } from './backup';
import { closeDatabase, getDatabase } from './client';

async function main(): Promise<void> {
  const connection = getDatabase();
  try {
    const file = await backupDatabase(connection, {
      dir: config.backupDir,
      keep: config.backupKeep,
    });
    console.log(`[db:backup] Copia segura en ${file}`);
  } finally {
    closeDatabase();
  }
}

void main();
