import type { RealtimeHub } from './hub';
import { nowIso } from './hub';

/** Avisa a las pantallas del local que un pedido y el salón cambiaron. */
export function broadcastOrderUpdated(hub: RealtimeHub, tenantId: string, orderId: string): void {
  const at = nowIso();
  hub.broadcast(tenantId, { type: 'order.updated', orderId, at });
  hub.broadcast(tenantId, { type: 'tables.updated', at });
}

/** Avisa a la pantalla de cocina/barra que hay comandas nuevas o cambios. */
export function broadcastKitchenUpdated(hub: RealtimeHub, tenantId: string): void {
  hub.broadcast(tenantId, { type: 'kitchen.updated', at: nowIso() });
}

/** Avisa a la caja que cambió la sesión o los pagos del turno. */
export function broadcastCashUpdated(hub: RealtimeHub, tenantId: string): void {
  hub.broadcast(tenantId, { type: 'cash.updated', at: nowIso() });
}
