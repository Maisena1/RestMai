import type { FastifyInstance } from 'fastify';
import {
  categoryInputSchema,
  categoryUpdateSchema,
  modifierGroupInputSchema,
  modifierGroupUpdateSchema,
  productInputSchema,
  productUpdateSchema,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { HttpError } from '../lib/errors';
import { parseIdParam, parseWith } from '../lib/validation';
import {
  countProductsInCategory,
  createCategory,
  createModifierGroup,
  createProduct,
  deleteCategory,
  deleteModifierGroup,
  deleteProduct,
  getMenu,
  getModifierGroup,
  getProduct,
  listCategories,
  listModifierGroups,
  listProducts,
  updateCategory,
  updateModifierGroup,
  updateProduct,
} from '../repositories/catalog.repo';

interface ProductsQuery {
  includeInactive?: string;
  categoryId?: string;
}

export function catalogRoutes(db: AppDatabase) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canReadCatalog = requirePermission('catalog:read');
    const canWriteCatalog = requirePermission('catalog:write');
    const canReadMenu = requirePermission('menu:read');

    /* ---------------------------- Menú ---------------------------- */

    app.get('/menu', { preHandler: canReadMenu }, async (request) => {
      return getMenu(db, request.user.tenantId);
    });

    /* -------------------------- Categorías ------------------------ */

    app.get('/categories', { preHandler: canReadCatalog }, async (request) => {
      return listCategories(db, request.user.tenantId, { includeInactive: true });
    });

    app.post('/categories', { preHandler: canWriteCatalog }, async (request, reply) => {
      const input = parseWith(categoryInputSchema, request.body);
      const category = createCategory(db, request.user.tenantId, input);
      return reply.code(201).send(category);
    });

    app.patch('/categories/:id', { preHandler: canWriteCatalog }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(categoryUpdateSchema, request.body);
      return updateCategory(db, request.user.tenantId, id, input);
    });

    app.delete('/categories/:id', { preHandler: canWriteCatalog }, async (request, reply) => {
      const id = parseIdParam(request.params);
      const productCount = countProductsInCategory(db, request.user.tenantId, id);
      if (productCount > 0) {
        throw new HttpError(
          409,
          'CATEGORY_IN_USE',
          'No podés eliminar una categoría que tiene productos. Movelos o desactivalos primero.',
        );
      }
      deleteCategory(db, request.user.tenantId, id);
      return reply.code(204).send();
    });

    /* ---------------------- Grupos y modificadores ----------------- */

    app.get('/modifier-groups', { preHandler: canReadCatalog }, async (request) => {
      return listModifierGroups(db, request.user.tenantId);
    });

    app.get('/modifier-groups/:id', { preHandler: canReadCatalog }, async (request) => {
      const id = parseIdParam(request.params);
      return getModifierGroup(db, request.user.tenantId, id);
    });

    app.post('/modifier-groups', { preHandler: canWriteCatalog }, async (request, reply) => {
      const input = parseWith(modifierGroupInputSchema, request.body);
      const group = createModifierGroup(db, request.user.tenantId, input);
      return reply.code(201).send(group);
    });

    app.patch('/modifier-groups/:id', { preHandler: canWriteCatalog }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(modifierGroupUpdateSchema, request.body);
      return updateModifierGroup(db, request.user.tenantId, id, input);
    });

    app.delete('/modifier-groups/:id', { preHandler: canWriteCatalog }, async (request, reply) => {
      const id = parseIdParam(request.params);
      deleteModifierGroup(db, request.user.tenantId, id);
      return reply.code(204).send();
    });

    /* --------------------------- Productos ------------------------ */

    app.get('/products', { preHandler: canReadCatalog }, async (request) => {
      const query = request.query as ProductsQuery;
      return listProducts(db, request.user.tenantId, {
        includeInactive: query.includeInactive === 'true',
        categoryId: query.categoryId,
      });
    });

    app.get('/products/:id', { preHandler: canReadCatalog }, async (request) => {
      const id = parseIdParam(request.params);
      return getProduct(db, request.user.tenantId, id);
    });

    app.post('/products', { preHandler: canWriteCatalog }, async (request, reply) => {
      const input = parseWith(productInputSchema, request.body);
      const product = createProduct(db, request.user.tenantId, input);
      return reply.code(201).send(product);
    });

    app.patch('/products/:id', { preHandler: canWriteCatalog }, async (request) => {
      const id = parseIdParam(request.params);
      const input = parseWith(productUpdateSchema, request.body);
      return updateProduct(db, request.user.tenantId, id, input);
    });

    app.delete('/products/:id', { preHandler: canWriteCatalog }, async (request, reply) => {
      const id = parseIdParam(request.params);
      deleteProduct(db, request.user.tenantId, id);
      return reply.code(204).send();
    });
  };
}
