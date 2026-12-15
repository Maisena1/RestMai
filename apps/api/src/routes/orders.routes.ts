import type { FastifyInstance } from 'fastify';
import {
  addOrderItemSchema,
  mergeOrdersSchema,
  moveOrderSchema,
  openOrderSchema,
  orderItemParamsSchema,
  updateOrderItemSchema,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  addItemToOrder,
  cancelOrder,
  confirmOrderItems,
  getOrder,
  listAreasWithTables,
  listFrequentProducts,
  mergeOrders,
  moveOrder,
  openTableOrder,
  removeOrderItem,
  requestBill,
  sendOrderItems,
  updateOrderItem,
} from '../repositories/orders.repo';
import type { RealtimeHub } from '../realtime/hub';
import { broadcastKitchenUpdated, broadcastOrderUpdated } from '../realtime/broadcast';

export function ordersRoutes(db: AppDatabase, hub: RealtimeHub) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canRead = requirePermission('orders:read');
    const canWrite = requirePermission('orders:write');

    /* ----------------------------- Salón ---------------------------- */

    app.get('/tables', { preHandler: canRead }, async (request) => {
      return listAreasWithTables(db, request.user.tenantId);
    });

    /* --------------------------- Pedidos ---------------------------- */

    app.get('/orders/frequent-products', { preHandler: canRead }, async (request) => {
      const query = request.query as { limit?: string };
      const parsed = Number(query.limit);
      const limit = Number.isInteger(parsed) && parsed > 0 && parsed <= 20 ? parsed : 8;
      return listFrequentProducts(db, request.user.tenantId, limit);
    });

    app.get('/orders/:id', { preHandler: canRead }, async (request) => {
      const id = parseIdParam(request.params);
      return getOrder(db, request.user.tenantId, id);
    });

    app.post('/orders', { preHandler: canWrite }, async (request, reply) => {
      const input = parseWith(openOrderSchema, request.body);
      const order = openTableOrder(db, request.user.tenantId, input, request.user.sub);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      return reply.code(201).send(order);
    });

    app.post('/orders/:id/items', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(addOrderItemSchema, request.body);
      const order = addItemToOrder(db, request.user.tenantId, id, input, request.user.sub);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      return order;
    });

    app.patch('/orders/:id/items/:itemId', { preHandler: canWrite }, async (request) => {
      const params = parseWith(orderItemParamsSchema, request.params);
      const input = parseWith(updateOrderItemSchema, request.body);
      const order = updateOrderItem(db, request.user.tenantId, params.id, params.itemId, input);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      return order;
    });

    app.delete('/orders/:id/items/:itemId', { preHandler: canWrite }, async (request) => {
      const params = parseWith(orderItemParamsSchema, request.params);
      const order = removeOrderItem(db, request.user.tenantId, params.id, params.itemId);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      return order;
    });

    app.post('/orders/:id/send', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const order = sendOrderItems(db, request.user.tenantId, id, request.user.sub);
      broadcastKitchenUpdated(hub, request.user.tenantId);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      return order;
    });

    app.post('/orders/:id/confirm', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const result = confirmOrderItems(db, request.user.tenantId, id, request.user.sub);
      if (result.serviceMode === 'full') {
        broadcastKitchenUpdated(hub, request.user.tenantId);
      }
      broadcastOrderUpdated(hub, request.user.tenantId, id);
      return result.order;
    });

    app.post('/orders/:id/move', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(moveOrderSchema, request.body);
      const order = moveOrder(db, request.user.tenantId, id, input);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      return order;
    });

    app.post('/orders/:id/merge', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(mergeOrdersSchema, request.body);
      const order = mergeOrders(db, request.user.tenantId, id, input);
      broadcastOrderUpdated(hub, request.user.tenantId, order.id);
      broadcastOrderUpdated(hub, request.user.tenantId, input.sourceOrderId);
      return order;
    });

    app.post('/orders/:id/request-bill', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const order = requestBill(db, request.user.tenantId, id);
      hub.broadcast(request.user.tenantId, {
        type: 'tables.updated',
        at: new Date().toISOString(),
      });
      return order;
    });

    app.post('/orders/:id/cancel', { preHandler: canWrite }, async (request, reply) => {
      const id = parseIdParam(request.params);
      cancelOrder(db, request.user.tenantId, id);
      broadcastOrderUpdated(hub, request.user.tenantId, id);
      return reply.code(204).send();
    });
  };
}
