import type { FastifyInstance } from 'fastify';
import {
  closeCashSessionSchema,
  openCashSessionSchema,
  paymentParamsSchema,
  registerPaymentSchema,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { HttpError } from '../lib/errors';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  closeCashSession,
  deleteSale,
  getBill,
  getOpenCashSession,
  listCashSessions,
  listCashSessionSales,
  openCashSession,
  registerPayment,
  removePayment,
} from '../repositories/billing.repo';
import type { RealtimeHub } from '../realtime/hub';
import {
  broadcastCashUpdated,
  broadcastKitchenUpdated,
  broadcastOrderUpdated,
} from '../realtime/broadcast';

export function billingRoutes(db: AppDatabase, hub: RealtimeHub) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canReadPayments = requirePermission('payments:read');
    const canWritePayments = requirePermission('payments:write');
    const canReadCash = requirePermission('cash:read');
    const canWriteCash = requirePermission('cash:write');
    const canDeleteSales = requirePermission('sales:delete');

    /** La caja siempre trabaja sobre el local del usuario logueado. */
    function locationId(user: { locationId: string | null }): string {
      if (!user.locationId) {
        throw new HttpError(400, 'LOCATION_REQUIRED', 'El usuario no tiene un local asignado');
      }
      return user.locationId;
    }

    /* --------------------------- Cuenta ---------------------------- */

    app.get('/orders/:id/bill', { preHandler: canReadPayments }, async (request) => {
      const id = parseIdParam(request.params);
      return getBill(db, request.user.tenantId, id);
    });

    app.post('/orders/:id/payments', { preHandler: canWritePayments }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(registerPaymentSchema, request.body);
      const result = registerPayment(db, request.user.tenantId, id, input, request.user.sub);
      broadcastOrderUpdated(hub, request.user.tenantId, id);
      if (result.closed) {
        // Al cerrar la mesa, cocina puede sacar la comanda del tablero.
        broadcastKitchenUpdated(hub, request.user.tenantId);
      }
      broadcastCashUpdated(hub, request.user.tenantId);
      return result;
    });

    app.delete(
      '/orders/:id/payments/:paymentId',
      { preHandler: canWritePayments },
      async (request) => {
        const params = parseWith(paymentParamsSchema, request.params);
        const bill = removePayment(db, request.user.tenantId, params.id, params.paymentId);
        broadcastOrderUpdated(hub, request.user.tenantId, params.id);
        broadcastCashUpdated(hub, request.user.tenantId);
        return bill;
      },
    );

    app.delete('/orders/:id', { preHandler: canDeleteSales }, async (request, reply) => {
      const id = parseIdParam(request.params);
      deleteSale(db, request.user.tenantId, id);
      broadcastOrderUpdated(hub, request.user.tenantId, id);
      broadcastKitchenUpdated(hub, request.user.tenantId);
      broadcastCashUpdated(hub, request.user.tenantId);
      return reply.code(204).send();
    });

    /* ----------------------------- Caja ---------------------------- */

    app.get('/cash/current', { preHandler: canReadCash }, async (request) => {
      return getOpenCashSession(db, request.user.tenantId, locationId(request.user));
    });

    app.get('/cash/sessions', { preHandler: canReadCash }, async (request) => {
      const query = request.query as { limit?: string };
      const parsed = Number(query.limit);
      const limit = Number.isInteger(parsed) && parsed > 0 && parsed <= 50 ? parsed : 10;
      return listCashSessions(db, request.user.tenantId, locationId(request.user), limit);
    });

    app.get('/cash/sessions/:id/sales', { preHandler: canReadCash }, async (request) => {
      const id = parseIdParam(request.params);
      return listCashSessionSales(db, request.user.tenantId, locationId(request.user), id);
    });

    app.post('/cash/open', { preHandler: canWriteCash }, async (request, reply) => {
      const input = parseWith(openCashSessionSchema, request.body);
      const session = openCashSession(
        db,
        request.user.tenantId,
        locationId(request.user),
        input,
        request.user.sub,
      );
      broadcastCashUpdated(hub, request.user.tenantId);
      return reply.code(201).send(session);
    });

    app.post('/cash/close', { preHandler: canWriteCash }, async (request) => {
      const input = parseWith(closeCashSessionSchema, request.body);
      const session = closeCashSession(
        db,
        request.user.tenantId,
        locationId(request.user),
        input,
        request.user.sub,
      );
      broadcastCashUpdated(hub, request.user.tenantId);
      return session;
    });
  };
}
