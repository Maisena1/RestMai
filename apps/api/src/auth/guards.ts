import type { FastifyRequest } from 'fastify';
import { hasPermission, type Permission } from '@restmai/shared';
import { HttpError } from '../lib/errors';

/** Verifica el JWT del header Authorization y deja el usuario en request.user. */
export async function authenticate(request: FastifyRequest): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    throw new HttpError(401, 'UNAUTHORIZED', 'Sesión inválida o vencida. Volvé a ingresar.');
  }
}

/** Autentica y exige un permiso del rol. */
export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest): Promise<void> => {
    await authenticate(request);
    if (!hasPermission(request.user.role, permission)) {
      throw new HttpError(403, 'FORBIDDEN', 'No tenés permiso para realizar esta acción');
    }
  };
}
