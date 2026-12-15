import os from 'node:os';
import type { FastifyInstance } from 'fastify';
import type { NetworkInfo } from '@restmai/shared';
import { authenticate } from '../auth/guards';
import { config } from '../config';

/** Datos de red para armar el QR de conexión de los celulares. */
export function systemRoutes() {
  return async function plugin(app: FastifyInstance): Promise<void> {
    app.get('/system/network', { preHandler: authenticate }, async () => {
      const addresses: NetworkInfo['addresses'] = [];
      for (const [iface, list] of Object.entries(os.networkInterfaces())) {
        for (const net of list ?? []) {
          if (net.family !== 'IPv4' || net.internal) continue;
          addresses.push({ address: net.address, iface });
        }
      }
      const info: NetworkInfo = { addresses, port: config.port };
      return info;
    });
  };
}
