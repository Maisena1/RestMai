import type { FastifyInstance } from 'fastify';
import {
  ingredientInputSchema,
  ingredientUpdateSchema,
  recipeInputSchema,
  stockMovementInputSchema,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  addStockMovement,
  createIngredient,
  deleteIngredient,
  getRecipe,
  listIngredients,
  listStockMovements,
  setRecipe,
  updateIngredient,
} from '../repositories/stock.repo';

export function stockRoutes(db: AppDatabase) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canRead = requirePermission('stock:read');
    const canWrite = requirePermission('stock:write');

    /* --------------------------- Insumos ---------------------------- */

    app.get('/ingredients', { preHandler: canRead }, async (request) => {
      return listIngredients(db, request.user.tenantId);
    });

    app.post('/ingredients', { preHandler: canWrite }, async (request, reply) => {
      const input = parseWith(ingredientInputSchema, request.body);
      return reply.code(201).send(createIngredient(db, request.user.tenantId, input));
    });

    app.patch('/ingredients/:id', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(ingredientUpdateSchema, request.body);
      return updateIngredient(db, request.user.tenantId, id, input);
    });

    app.delete('/ingredients/:id', { preHandler: canWrite }, async (request, reply) => {
      const id = parseIdParam(request.params);
      deleteIngredient(db, request.user.tenantId, id);
      return reply.code(204).send();
    });

    /* ------------------------- Movimientos -------------------------- */

    app.get('/ingredients/:id/movements', { preHandler: canRead }, async (request) => {
      const id = parseIdParam(request.params);
      const query = request.query as { limit?: string };
      const parsed = Number(query.limit);
      const limit = Number.isInteger(parsed) && parsed > 0 && parsed <= 100 ? parsed : 30;
      return listStockMovements(db, request.user.tenantId, id, limit);
    });

    app.post('/ingredients/:id/movements', { preHandler: canWrite }, async (request, reply) => {
      const id = parseIdParam(request.params);
      const input = parseWith(stockMovementInputSchema, request.body);
      const result = addStockMovement(db, request.user.tenantId, id, input, request.user.sub);
      return reply.code(201).send(result);
    });

    /* --------------------------- Recetas ---------------------------- */

    app.get('/products/:id/recipe', { preHandler: canRead }, async (request) => {
      const id = parseIdParam(request.params);
      return getRecipe(db, request.user.tenantId, id);
    });

    app.put('/products/:id/recipe', { preHandler: canWrite }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(recipeInputSchema, request.body);
      return setRecipe(db, request.user.tenantId, id, input);
    });
  };
}
