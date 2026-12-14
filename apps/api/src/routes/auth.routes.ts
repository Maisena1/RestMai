import type { FastifyInstance } from 'fastify';
import { loginInputSchema, type LoginResult } from '@restmai/shared';
import { config } from '../config';
import type { AppDatabase } from '../db/client';
import { authenticate } from '../auth/guards';
import type { JwtPayload } from '../auth/jwt';
import { verifyPin } from '../auth/pin';
import { HttpError } from '../lib/errors';
import { parseWith } from '../lib/validation';
import {
  findUserById,
  getTenantBySlug,
  listStaff,
  toAuthUser,
  touchLastLogin,
} from '../repositories/users.repo';

export function authRoutes(db: AppDatabase) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    /** Listado público para que el mozo elija su usuario y marque el PIN. */
    app.get('/staff', async () => {
      const tenant = getTenantBySlug(db, config.defaultTenantSlug);
      if (!tenant) return [];
      return listStaff(db, tenant.id);
    });

    app.post(
      '/login',
      { config: { rateLimit: { max: config.loginRateLimitMax, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const input = parseWith(loginInputSchema, request.body);
        const user = findUserById(db, input.userId);

        if (!user || !user.active || !verifyPin(input.pin, user.pinHash, user.pinSalt)) {
          throw new HttpError(401, 'INVALID_CREDENTIALS', 'Usuario o PIN incorrectos');
        }

        const now = new Date().toISOString();
        touchLastLogin(db, user.id, now);

        const payload: JwtPayload = {
          sub: user.id,
          tenantId: user.tenantId,
          locationId: user.locationId,
          role: user.role,
          name: user.name,
        };
        const token = app.jwt.sign(payload, { expiresIn: '12h' });
        const result: LoginResult = { token, user: toAuthUser(user) };
        return reply.send(result);
      },
    );

    app.get('/me', { preHandler: authenticate }, async (request) => {
      const user = findUserById(db, request.user.sub);
      if (!user || !user.active) {
        throw new HttpError(401, 'UNAUTHORIZED', 'La sesión ya no es válida');
      }
      return toAuthUser(user);
    });
  };
}
