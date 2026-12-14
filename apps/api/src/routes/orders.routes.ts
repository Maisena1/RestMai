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
  getOrder,
  listAreasWithTables,
  listFrequentProducts,
  mergeOrders,
  moveOrder,
  openTableOrder,
  removeOrderItem,
  sendOrderItems,
  updateOrderItem,
} from '../repositories/orders.repo';

export function ordersRoutes(db: AppDatabase) {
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
      return reply.code(201).send(order);
    });

    app.post('/orders/:id/items', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(addOrderItemSchema, request.body);
      return addItemToOrder(db, request.user.tenantId, id, input, request.user.sub);
    });

    app.patch('/orders/:id/items/:itemId', { preHandler: canWrite }, async (request) => {
      const params = parseWith(orderItemParamsSchema, request.params);
      const input = parseWith(updateOrderItemSchema, request.body);
      return updateOrderItem(db, request.user.tenantId, params.id, params.itemId, input);
    });

    app.delete('/orders/:id/items/:itemId', { preHandler: canWrite }, async (request) => {
      const params = parseWith(orderItemParamsSchema, request.params);
      return removeOrderItem(db, request.user.tenantId, params.id, params.itemId);
    });

    app.post('/orders/:id/send', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      return sendOrderItems(db, request.user.tenantId, id, request.user.sub);
    });

    app.post('/orders/:id/move', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(moveOrderSchema, request.body);
      return moveOrder(db, request.user.tenantId, id, input);
    });

    app.post('/orders/:id/merge', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(mergeOrdersSchema, request.body);
      return mergeOrders(db, request.user.tenantId, id, input);
    });

    app.post('/orders/:id/cancel', { preHandler: canWrite }, async (request, reply) => {
      const id = parseIdParam(request.params);
      cancelOrder(db, request.user.tenantId, id);
      return reply.code(204).send();
    });
  };
}
