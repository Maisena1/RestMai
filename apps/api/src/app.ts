import type { FastifyInstance, FastifyReply } from 'fastify';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { HealthResponse } from '@restmai/shared';
import { APP_VERSION, config, repoRoot } from './config';
import type { DatabaseConnection } from './db/client';
import { HttpError, type ApiErrorPayload } from './lib/errors';
import { registerIdempotency } from './lib/idempotency';
import { authRoutes } from './routes/auth.routes';
import { billingRoutes } from './routes/billing.routes';
import { catalogRoutes } from './routes/catalog.routes';
import { dashboardRoutes } from './routes/dashboard.routes';
import { kitchenRoutes } from './routes/kitchen.routes';
import { ordersRoutes } from './routes/orders.routes';
import { printingRoutes } from './routes/printing.routes';
import { stockRoutes } from './routes/stock.routes';
import { staffRoutes } from './routes/staff.routes';
import { systemRoutes } from './routes/system.routes';
import { tablesRoutes } from './routes/tables.routes';
import { usersRoutes } from './routes/users.routes';
import { createSystemPrinterDriver, type PrinterDriver } from './printing/driver';
import { RealtimeHub } from './realtime/hub';
import { realtimeRoutes } from './realtime/routes';

export interface BuildAppOptions {
  connection: DatabaseConnection;
  logger?: boolean;
  realtime?: RealtimeHub;
  /** Servir la web compilada. En tests se apaga para que la raíz sea la de la API. */
  serveWeb?: boolean;
  /** Driver de impresora; en tests se reemplaza por uno falso. */
  printerDriver?: PrinterDriver;
}

/**
 * Construye la app Fastify sin abrir puertos, para poder testearla con inject().
 */
export function buildApp({
  connection,
  logger = false,
  realtime = new RealtimeHub(),
  serveWeb = config.serveWeb,
  printerDriver = createSystemPrinterDriver(),
}: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: logger
      ? {
          level: config.logLevel,
          // Nunca loguear tokens ni cabeceras sensibles.
          redact: ['req.headers.authorization', 'req.headers.cookie'],
        }
      : false,
  });

  // En local la web corre en otro puerto (Vite). En producción se restringe.
  app.register(cors, { origin: true });
  app.register(jwt, { secret: config.jwtSecret });
  app.register(rateLimit, {
    global: true,
    max: config.rateLimitMax,
    timeWindow: '1 minute',
  });
  registerIdempotency(app, connection.db);

  // En la instalación del local la API sirve también la web compilada.
  const webDist = path.join(repoRoot, 'apps', 'web', 'dist');
  const serveBuiltWeb = serveWeb && existsSync(path.join(webDist, 'index.html'));
  if (serveBuiltWeb) {
    app.register(fastifyStatic, { root: webDist });
  }
  app.register(realtimeRoutes(realtime));

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      const payload: ApiErrorPayload = {
        error: { code: error.code, message: error.message, details: error.details },
      };
      return reply.code(error.statusCode).send(payload);
    }

    if (typeof error === 'object' && error !== null) {
      const candidate = error as { statusCode?: unknown; code?: unknown };
      if (typeof candidate.statusCode === 'number' && candidate.statusCode < 500) {
        const payload: ApiErrorPayload = {
          error: {
            code: typeof candidate.code === 'string' ? candidate.code : 'BAD_REQUEST',
            message: 'La solicitud no es válida',
          },
        };
        return reply.code(candidate.statusCode).send(payload);
      }
    }

    request.log.error({ err: error }, 'Error no controlado');
    const payload: ApiErrorPayload = {
      error: { code: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado' },
    };
    return reply.code(500).send(payload);
  });

  app.setNotFoundHandler((request, reply) => {
    // SPA: cualquier ruta de la web vuelve a index.html.
    const url = request.raw.url ?? '';
    if (
      serveBuiltWeb &&
      request.method === 'GET' &&
      !url.startsWith('/api') &&
      !url.startsWith('/ws') &&
      !url.startsWith('/health')
    ) {
      return reply.sendFile('index.html');
    }

    const payload: ApiErrorPayload = {
      error: { code: 'NOT_FOUND', message: 'La ruta solicitada no existe' },
    };
    return reply.code(404).send(payload);
  });

  app.register(authRoutes(connection.db), { prefix: '/api/auth' });
  app.register(catalogRoutes(connection.db), { prefix: '/api' });
  app.register(ordersRoutes(connection.db, realtime), { prefix: '/api' });
  app.register(tablesRoutes(connection.db, realtime), { prefix: '/api' });
  app.register(printingRoutes(connection.db, printerDriver), { prefix: '/api' });
  app.register(kitchenRoutes(connection.db, realtime), { prefix: '/api' });
  app.register(billingRoutes(connection.db, realtime), { prefix: '/api' });
  app.register(stockRoutes(connection.db), { prefix: '/api' });
  app.register(dashboardRoutes(connection.db), { prefix: '/api' });
  app.register(usersRoutes(connection.db), { prefix: '/api' });
  app.register(staffRoutes(connection.db), { prefix: '/api' });
  app.register(systemRoutes(), { prefix: '/api' });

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
            'SELECT (SELECT COUNT(*) FROM categories) AS categories, (SELECT COUNT(*) FROM products) AS products, (SELECT COUNT(*) FROM "tables") AS tables, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM modifier_groups) AS modifierGroups',
          )
          .get() as {
          categories: number;
          products: number;
          tables: number;
          users: number;
          modifierGroups: number;
        };
        seed = {
          categories: row.categories,
          products: row.products,
          tables: row.tables,
          users: row.users,
          modifierGroups: row.modifierGroups,
        };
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

  app.get('/', async (_request, reply) => {
    if (serveBuiltWeb) return reply.sendFile('index.html');
    return {
      service: 'restmai-api',
      version: APP_VERSION,
      health: '/health',
    };
  });

  return app;
}
