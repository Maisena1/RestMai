import type { FastifyInstance } from 'fastify';
import { dashboardQuerySchema } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { parseWith } from '../lib/validation';
import { getDashboard } from '../repositories/dashboard.repo';

export function dashboardRoutes(db: AppDatabase) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    app.get('/dashboard', { preHandler: requirePermission('dashboard:read') }, async (request) => {
      const query = parseWith(dashboardQuerySchema, request.query);
      return getDashboard(db, request.user.tenantId, query);
    });
  };
}
