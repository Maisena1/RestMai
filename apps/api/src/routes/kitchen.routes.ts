import type { FastifyInstance } from 'fastify';
import { stationSchema, updateSettingsSchema } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { authenticate, requirePermission } from '../auth/guards';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  getKitchenBoard,
  getLocationSettings,
  markTicketReady,
  startTicket,
  updateLocationSettings,
} from '../repositories/kitchen.repo';
import type { RealtimeHub } from '../realtime/hub';
import { nowIso } from '../realtime/hub';
import { broadcastKitchenUpdated, broadcastOrderUpdated } from '../realtime/broadcast';

export function kitchenRoutes(db: AppDatabase, hub: RealtimeHub) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canRead = requirePermission('kitchen:read');
    const canWrite = requirePermission('kitchen:write');

    app.get('/kitchen/board', { preHandler: canRead }, async (request) => {
      const query = request.query as { station?: string };
      const station = parseWith(stationSchema, query.station ?? 'kitchen');
      return getKitchenBoard(db, request.user.tenantId, station);
    });

    app.post('/tickets/:id/start', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const result = startTicket(db, request.user.tenantId, id);
      if (result.changed) {
        broadcastKitchenUpdated(hub, request.user.tenantId);
        broadcastOrderUpdated(hub, request.user.tenantId, result.ticket.orderId);
      }
      return result.ticket;
    });

    app.post('/tickets/:id/ready', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const result = markTicketReady(db, request.user.tenantId, id);
      if (result.changed) {
        const tenantId = request.user.tenantId;
        broadcastKitchenUpdated(hub, tenantId);
        broadcastOrderUpdated(hub, tenantId, result.ticket.orderId);
        hub.broadcast(tenantId, {
          type: 'ticket.ready',
          ticketId: result.ticket.id,
          orderId: result.ticket.orderId,
          tableId: result.ticket.tableId,
          tableName: result.ticket.tableName,
          station: result.ticket.station,
          number: result.ticket.number,
          items: result.ticket.items
            .filter((item) => item.status !== 'cancelled')
            .map((item) => ({
              name: item.productName,
              quantity: item.quantity,
              notes: item.notes,
            })),
          at: nowIso(),
        });
      }
      return result.ticket;
    });

    /* ------------------------- Ajustes del local ------------------------ */

    app.get('/settings', { preHandler: authenticate }, async (request) => {
      return getLocationSettings(db, request.user.tenantId, request.user.locationId);
    });

    app.patch('/settings', { preHandler: requirePermission('catalog:write') }, async (request) => {
      const input = parseWith(updateSettingsSchema, request.body);
      return updateLocationSettings(db, request.user.tenantId, request.user.locationId, input);
    });
  };
}
