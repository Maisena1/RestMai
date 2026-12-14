import type { RealtimeEvent } from '@restmai/shared';

/** Lo mínimo que el hub necesita de un socket para poder testearlo sin red. */
export interface RealtimeSocket {
  readyState: number;
  send: (data: string) => void;
}

export interface RealtimeClient {
  socket: RealtimeSocket;
  tenantId: string;
  userId: string;
}

const OPEN = 1;

/**
 * Registro en memoria de clientes WebSocket por tenant. La API es un único
 * proceso, así que no hace falta un bus externo: cuando cambia un pedido se
 * empuja el evento a todos los navegadores conectados del local.
 */
export class RealtimeHub {
  private readonly clients = new Set<RealtimeClient>();

  add(client: RealtimeClient): () => void {
    this.clients.add(client);
    return () => {
      this.clients.delete(client);
    };
  }

  broadcast(tenantId: string, event: RealtimeEvent): void {
    const payload = JSON.stringify(event);
    for (const client of this.clients) {
      if (client.tenantId !== tenantId || client.socket.readyState !== OPEN) continue;
      try {
        client.socket.send(payload);
      } catch {
        // Un cliente roto no frena el resto del local.
        this.clients.delete(client);
      }
    }
  }

  count(tenantId?: string): number {
    if (!tenantId) return this.clients.size;
    let total = 0;
    for (const client of this.clients) {
      if (client.tenantId === tenantId) total += 1;
    }
    return total;
  }

  clear(): void {
    this.clients.clear();
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
