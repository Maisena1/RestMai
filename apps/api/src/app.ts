import type { FastifyInstance, FastifyReply } from 'fastify';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import type { HealthResponse } from '@restmai/shared';
import { APP_VERSION } from './config';
import type { DatabaseConnection } from './db/client';

export interface BuildAppOptions {
  connection: DatabaseConnection;
  logger?: boolean;
}

/**
 * Construye la app Fastify sin abrir puertos, para poder testearla con inject().
 */
export function buildApp({ connection, logger = false }: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger,
  });

  // En local la web corre en otro puerto (Vite). En producción se restringe.
  app.register(cors, { origin: true });

  app.get('/health', async (_request, reply: FastifyReply) => {
    const { sqlite } = connection;

    let databaseOk = false;
    let journalMode = 'unknown';
    let foreignKeys = false;

    try {
      sqlite.prepare('SELECT 1 AS ok').get();
      journalMode = String(sqlite.pragma('journal_mode', { simple: true }));
      foreignKeys = sqlite.pragma('foreign_keys', { simple: true }) === 1;
      databaseOk = true;
    } catch {
      databaseOk = false;
    }

    let seed: HealthResponse['seed'] = null;
    if (databaseOk) {
      try {
        const row = sqlite
          .prepare(
            'SELECT (SELECT COUNT(*) FROM categories) AS categories, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM "tables") AS tables',
          )
          .get() as { categories: number; products: number; tables: number };
        seed = { categories: row.categories, products: row.products, tables: row.tables };
      } catch {
        // Todavía no corrieron las migraciones: la API igual responde.
        seed = null;
      }
    }

    const payload: HealthResponse = {
      status: databaseOk ? 'ok' : 'error',
      service: 'restmai-api',
      version: APP_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      database: {
        status: databaseOk ? 'ok' : 'error',
        engine: 'sqlite',
        journalMode,
        foreignKeys,
      },
      seed,
    };

    return reply.code(databaseOk ? 200 : 503).send(payload);
  });

  app.get('/', async () => ({
    service: 'restmai-api',
    version: APP_VERSION,
    health: '/health',
  }));

  return app;
}
