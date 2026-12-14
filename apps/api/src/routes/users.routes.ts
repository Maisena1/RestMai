import type { FastifyInstance } from 'fastify';
import { resetPinSchema } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { parseIdParam, parseWith } from '../lib/validation';
import { listUsers, resetUserPin } from '../repositories/users.repo';

/**
 * Administración de usuarios. En esta fase el rol programador solo puede
 * listar usuarios y resetear su PIN (recuperación cuando alguien lo olvida).
 */
export function usersRoutes(db: AppDatabase) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canRead = requirePermission('users:read');
    const canWrite = requirePermission('users:write');

    app.get('/users', { preHandler: canRead }, async (request) => {
      return listUsers(db, request.user.tenantId);
    });

    app.patch('/users/:id/pin', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(resetPinSchema, request.body);
      return resetUserPin(db, request.user.tenantId, id, input.pin);
    });
  };
}
