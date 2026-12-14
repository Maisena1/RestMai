import { buildApp } from './app';
import { config } from './config';
import { closeDatabase, getDatabase, migrateDatabase } from './db/client';

async function main(): Promise<void> {
  const connection = getDatabase();
  migrateDatabase(connection.db);

  const app = buildApp({ connection, logger: true });

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info({ signal }, 'Cerrando API...');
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
