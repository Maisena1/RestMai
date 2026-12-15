import type { FastifyInstance } from 'fastify';
import { createStaffSchema, resetPinSchema, updateStaffSchema } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  createStaffMember,
  listStaffMembers,
  resetStaffPin,
  updateStaffMember,
} from '../repositories/users.repo';

/**
 * Personal del local: el dueño o encargado agrega mozos/cocina/caja y les
 * asigna el PIN. No toca cuentas de dueño ni del programador.
 */
export function staffRoutes(db: AppDatabase) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canRead = requirePermission('staff:read');
    const canWrite = requirePermission('staff:write');

    app.get('/staff', { preHandler: canRead }, async (request) => {
      return listStaffMembers(db, request.user.tenantId);
    });

    app.post('/staff', { preHandler: canWrite }, async (request, reply) => {
      const input = parseWith(createStaffSchema, request.body);
      const member = createStaffMember(db, request.user.tenantId, request.user.locationId, input);
      return reply.code(201).send(member);
    });

    app.patch('/staff/:id', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(updateStaffSchema, request.body);
      return updateStaffMember(db, request.user.tenantId, id, input);
    });

    app.patch('/staff/:id/pin', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(resetPinSchema, request.body);
      return resetStaffPin(db, request.user.tenantId, id, input.pin);
    });
  };
}
