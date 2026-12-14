import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/client';
import { idempotencyKeys } from '../db/schema';
import type { JwtPayload } from '../auth/jwt';

declare module 'fastify' {
  interface FastifyRequest {
    idempotencyKey: string;
    idempotencyTenantId: string;
  }
}

/** Una reserva sin respuesta más vieja que esto se considera abandonada. */
const STALE_MS = 60_000;

/**
 * Idempotencia para la cola offline.
 *
 * El cliente manda `Idempotency-Key: <operation_id>` en cada escritura. La
 * primera vez se reserva la clave y, al responder con éxito, se guarda el
 * cuerpo. Un reenvío con la misma clave recibe exactamente la misma respuesta
 * y el trabajo no se ejecuta dos veces.
 */
export function registerIdempotency(app: FastifyInstance, db: AppDatabase): void {
  app.decorateRequest('idempotencyKey', '');
  app.decorateRequest('idempotencyTenantId', '');

  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') {
      return;
    }

    const key = request.headers['idempotency-key'];
    if (typeof key !== 'string' || key.length < 8 || key.length > 100) return;

    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) return;

    let payload: JwtPayload;
    try {
      payload = app.jwt.verify<JwtPayload>(authorization.slice(7));
    } catch {
      return; // La autenticación normal rechaza el token.
    }

    const tenantId = payload.tenantId;
    const where = and(eq(idempotencyKeys.tenantId, tenantId), eq(idempotencyKeys.key, key));
    const row = db.select().from(idempotencyKeys).where(where).get();

    if (row?.responseBody !== null && row?.responseBody !== undefined) {
      const status = row.statusCode ?? 200;
      reply.code(status);
      if (status === 204) return reply.send();
      return reply.type('application/json').send(row.responseBody);
    }

    if (row) {
      const age = Date.now() - new Date(row.createdAt).getTime();
      if (age < STALE_MS) {
        return reply.code(409).send({
          error: {
            code: 'OPERATION_IN_PROGRESS',
            message: 'La operación todavía se está procesando',
          },
        });
      }
      db.delete(idempotencyKeys).where(where).run();
    }

    try {
      db.insert(idempotencyKeys)
        .values({
          tenantId,
          key,
          userId: payload.sub,
          method: request.method,
          path: request.url,
        })
        .run();
    } catch {
      return reply.code(409).send({
        error: {
          code: 'OPERATION_IN_PROGRESS',
          message: 'La operación todavía se está procesando',
        },
      });
    }

    request.idempotencyKey = key;
    request.idempotencyTenantId = tenantId;
  });

  app.addHook('onSend', async (request, reply, payload) => {
    const key = request.idempotencyKey;
    const tenantId = request.idempotencyTenantId;
    if (!key || !tenantId) return payload;

    const where = and(eq(idempotencyKeys.tenantId, tenantId), eq(idempotencyKeys.key, key));

    // Si falló, se libera la clave para que el cliente pueda corregir y reintentar.
    if (reply.statusCode >= 400) {
      db.delete(idempotencyKeys).where(where).run();
      return payload;
    }

    let body = '';
    if (typeof payload === 'string') body = payload;
    else if (payload != null) body = String(payload);

    db.update(idempotencyKeys)
      .set({ statusCode: reply.statusCode, responseBody: body })
      .where(where)
      .run();
    return payload;
  });
}
