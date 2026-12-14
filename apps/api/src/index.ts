import { buildApp } from './app';
import { config } from './config';
import { startBackupScheduler } from './db/backup';
import { closeDatabase, getDatabase, migrateDatabase } from './db/client';

async function main(): Promise<void> {
  const connection = getDatabase();
  migrateDatabase(connection.db);

  const app = buildApp({ connection, logger: true });
  const stopBackups = startBackupScheduler(connection, {
    dir: config.backupDir,
    keep: config.backupKeep,
    intervalMinutes: config.backupIntervalMinutes,
    log: (message) => app.log.info(message),
  });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Cerrando API...');
    stopBackups();
    try {
      await app.close();
    } finally {
      closeDatabase();
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    await app.listen({ host: config.host, port: config.port });
    app.log.info(`Base de datos: ${config.databasePath}`);
  } catch (error) {
    app.log.error(error, 'No se pudo iniciar la API');
    closeDatabase();
    process.exit(1);
  }
}

void main();
