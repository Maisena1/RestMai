import type { FastifyInstance } from 'fastify';
import {
  areaInputSchema,
  areaUpdateSchema,
  tableInputSchema,
  tableUpdateSchema,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { HttpError } from '../lib/errors';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  archiveTable,
  createArea,
  createTable,
  deleteArea,
  updateArea,
  updateTable,
} from '../repositories/tables.repo';
import type { RealtimeHub } from '../realtime/hub';

export function tablesRoutes(db: AppDatabase, hub: RealtimeHub) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canManageRoom = requirePermission('catalog:write');

    function broadcastTables(tenantId: string): void {
      hub.broadcast(tenantId, { type: 'tables.updated', at: new Date().toISOString() });
    }

    function locationId(user: { locationId: string | null }): string {
      if (!user.locationId) {
        throw new HttpError(400, 'LOCATION_REQUIRED', 'El usuario no tiene un local asignado');
      }
      return user.locationId;
    }

    /* ---------------------------- Áreas ---------------------------- */

    app.post('/areas', { preHandler: canManageRoom }, async (request, reply) => {
      const input = parseWith(areaInputSchema, request.body);
      const area = createArea(db, request.user.tenantId, locationId(request.user), input);
      broadcastTables(request.user.tenantId);
      return reply.code(201).send(area);
    });

    app.patch('/areas/:id', { preHandler: canManageRoom }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(areaUpdateSchema, request.body);
      const area = updateArea(db, request.user.tenantId, id, input);
      broadcastTables(request.user.tenantId);
      return area;
    });

    app.delete('/areas/:id', { preHandler: canManageRoom }, async (request, reply) => {
      const id = parseIdParam(request.params);
      deleteArea(db, request.user.tenantId, id);
      broadcastTables(request.user.tenantId);
      return reply.code(204).send();
    });

    /* ---------------------------- Mesas ---------------------------- */

    app.post('/tables', { preHandler: canManageRoom }, async (request, reply) => {
      const input = parseWith(tableInputSchema, request.body);
      const table = createTable(db, request.user.tenantId, input);
      broadcastTables(request.user.tenantId);
      return reply.code(201).send(table);
    });

    app.patch('/tables/:id', { preHandler: canManageRoom }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(tableUpdateSchema, request.body);
      const table = updateTable(db, request.user.tenantId, id, input);
      broadcastTables(request.user.tenantId);
      return table;
    });

    app.delete('/tables/:id', { preHandler: canManageRoom }, async (request, reply) => {
      const id = parseIdParam(request.params);
      archiveTable(db, request.user.tenantId, id);
      broadcastTables(request.user.tenantId);
      return reply.code(204).send();
    });
  };
}
