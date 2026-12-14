import type { FastifyInstance } from 'fastify';
import websocket from '@fastify/websocket';
import type { JwtPayload } from '../auth/jwt';
import { RealtimeHub } from './hub';

/**
 * Canal de tiempo real. El navegador no puede mandar headers en un WebSocket,
 * así que el JWT viaja como query param: `/ws?token=...`.
 *
 * Solo se emiten eventos del tenant del usuario autenticado; la información
 * sensible se sigue leyendo por HTTP.
 */
export function realtimeRoutes(hub: RealtimeHub) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    await app.register(websocket);

    app.get('/ws', { websocket: true }, (socket, request) => {
      const token = (request.query as { token?: string }).token;
      let payload: JwtPayload;
      try {
        if (!token) throw new Error('missing token');
        payload = app.jwt.verify<JwtPayload>(token);
      } catch {
        socket.close(1008, 'unauthorized');
        return;
      }

      const detach = hub.add({
        socket,
        tenantId: payload.tenantId,
        userId: payload.sub,
      });

      let alive = true;
      socket.on('pong', () => {
        alive = true;
      });
      const heartbeat = setInterval(() => {
        if (!alive) {
          socket.terminate();
          return;
        }
        alive = false;
        socket.ping();
      }, 30_000);

      socket.on('close', () => {
        clearInterval(heartbeat);
        detach();
      });
    });
  };
}
