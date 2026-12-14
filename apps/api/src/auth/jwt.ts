import type { UserRole } from '@restmai/shared';

/** Datos que viajan firmados en el JWT. */
export interface JwtPayload {
  sub: string;
  tenantId: string;
  locationId: string | null;
  role: UserRole;
  name: string;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload;
  }
}
