import { and, asc, desc, eq, gte, inArray, ne, sql } from 'drizzle-orm';
import {
  type Ingredient,
  type IngredientInput,
  type IngredientUpdate,
  type Recipe,
  type RecipeInput,
  type StockMovement,
  type StockMovementInput,
  suggestedRestockQty,
} from '@restmai/shared';
import { createId } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import {
  ingredients,
  orderItems,
  products,
  recipeItems,
  stockMovements,
  users,
} from '../db/schema';
import { HttpError, isUniqueConstraintError } from '../lib/errors';

const now = (): string => new Date().toISOString();

/** El mismo tipo que recibe el callback de `db.transaction`. */
type Tx = Parameters<Parameters<AppDatabase['transaction']>[0]>[0];

function requireIngredient(db: AppDatabase, tenantId: string, ingredientId: string) {
  const row = db
    .select()
    .from(ingredients)
    .where(and(eq(ingredients.id, ingredientId), eq(ingredients.tenantId, tenantId)))
    .get();
  if (!row) throw new HttpError(404, 'INGREDIENT_NOT_FOUND', 'El insumo no existe');
  return row;
}

function consumedLast14Days(db: AppDatabase, tenantId: string): Map<string, number> {
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const rows = db
    .select({
      ingredientId: stockMovements.ingredientId,
      consumed: sql<number>`coalesce(sum(-${stockMovements.quantityDelta}), 0)`,
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        eq(stockMovements.kind, 'sale'),
        gte(stockMovements.createdAt, cutoff),
      ),
    )
    .groupBy(stockMovements.ingredientId)
    .all();
  return new Map(rows.map((row) => [row.ingredientId, Number(row.consumed)]));
}

function toIngredient(row: typeof ingredients.$inferSelect, consumed14d: number): Ingredient {
  const lowStock = row.minQty > 0 && row.stockQty <= row.minQty;
  return {
    id: row.id,
    name: row.name,
    unit: row.unit,
    stockQty: row.stockQty,
    minQty: row.minQty,
    costCents: row.costCents,
    active: row.active,
    lowStock,
    consumed14d,
    suggestedQty: lowStock
      ? suggestedRestockQty({
          stockQty: row.stockQty,
          minQty: row.minQty,
          consumed14d,
        })
      : 0,
    createdAt: row.createdAt,
  };
}

export function listIngredients(db: AppDatabase, tenantId: string): Ingredient[] {
  const rows = db
    .select()
    .from(ingredients)
    .where(eq(ingredients.tenantId, tenantId))
    .orderBy(asc(ingredients.name))
    .all();
  const consumed = consumedLast14Days(db, tenantId);
  return rows.map((row) => toIngredient(row, consumed.get(row.id) ?? 0));
}

export function createIngredient(
  db: AppDatabase,
  tenantId: string,
  input: IngredientInput,
): Ingredient {
  const id = createId();
  try {
    db.insert(ingredients)
      .values({
        id,
        tenantId,
        name: input.name,
        unit: input.unit,
        minQty: input.minQty,
        costCents: input.costCents,
      })
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new HttpError(409, 'INGREDIENT_NAME_TAKEN', 'Ya existe un insumo con ese nombre');
    }
    throw error;
  }
  return toIngredient(requireIngredient(db, tenantId, id), 0);
}

export function updateIngredient(
  db: AppDatabase,
  tenantId: string,
  ingredientId: string,
  input: IngredientUpdate,
): Ingredient {
  requireIngredient(db, tenantId, ingredientId);
  try {
    db.update(ingredients)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.unit !== undefined ? { unit: input.unit } : {}),
        ...(input.minQty !== undefined ? { minQty: input.minQty } : {}),
        ...(input.costCents !== undefined ? { costCents: input.costCents } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        updatedAt: now(),
      })
      .where(eq(ingredients.id, ingredientId))
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new HttpError(409, 'INGREDIENT_NAME_TAKEN', 'Ya existe un insumo con ese nombre');
    }
    throw error;
  }
  const consumed = consumedLast14Days(db, tenantId).get(ingredientId) ?? 0;
  return toIngredient(requireIngredient(db, tenantId, ingredientId), consumed);
}

export function deleteIngredient(db: AppDatabase, tenantId: string, ingredientId: string): void {
  requireIngredient(db, tenantId, ingredientId);

  const inRecipe = db
    .select({ id: recipeItems.id })
    .from(recipeItems)
    .where(eq(recipeItems.ingredientId, ingredientId))
    .get();
  if (inRecipe) {
    throw new HttpError(
      409,
      'INGREDIENT_IN_USE',
      'El insumo se usa en una receta: quitálo antes de borrarlo',
    );
  }

  const hasMovements = db
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(eq(stockMovements.ingredientId, ingredientId))
    .get();
  if (hasMovements) {
    throw new HttpError(
      409,
      'INGREDIENT_HAS_MOVEMENTS',
      'El insumo tiene movimientos de stock: desactivalo en vez de borrarlo',
    );
  }

  db.delete(ingredients).where(eq(ingredients.id, ingredientId)).run();
}

/* ------------------------------------------------------------------ */
/* Movimientos                                                        */
/* ------------------------------------------------------------------ */

export interface MovementResult {
  ingredient: Ingredient;
  movement: StockMovement;
}

export function addStockMovement(
  db: AppDatabase,
  tenantId: string,
  ingredientId: string,
  input: StockMovementInput,
  userId: string,
): MovementResult {
  const ingredient = requireIngredient(db, tenantId, ingredientId);

  let delta: number;
  switch (input.kind) {
    case 'purchase':
    case 'waste':
      if (input.quantity <= 0) {
        throw new HttpError(400, 'INVALID_QUANTITY', 'La cantidad debe ser mayor a cero');
      }
      delta = input.kind === 'purchase' ? input.quantity : -input.quantity;
      break;
    case 'adjustment':
      if (input.quantity === 0) {
        throw new HttpError(400, 'INVALID_QUANTITY', 'El ajuste no puede ser cero');
      }
      delta = input.quantity;
      break;
    case 'count':
      if (input.quantity < 0) {
        throw new HttpError(400, 'INVALID_QUANTITY', 'El conteo no puede ser negativo');
      }
      delta = input.quantity - ingredient.stockQty;
      break;
  }

  const movementId = createId();
  db.transaction((tx) => {
    tx.insert(stockMovements)
      .values({
        id: movementId,
        tenantId,
        ingredientId,
        kind: input.kind,
        quantityDelta: delta,
        unitCostCents: input.unitCostCents ?? null,
        notes: input.notes ?? null,
        createdBy: userId,
      })
      .run();
    tx.update(ingredients)
      .set({
        stockQty: sql`${ingredients.stockQty} + ${delta}`,
        ...(input.kind === 'purchase' && input.unitCostCents !== undefined
          ? { costCents: input.unitCostCents }
          : {}),
        updatedAt: now(),
      })
      .where(eq(ingredients.id, ingredientId))
      .run();
  });

  const movement = db
    .select({ movement: stockMovements, createdByName: users.name })
    .from(stockMovements)
    .leftJoin(users, eq(users.id, stockMovements.createdBy))
    .where(eq(stockMovements.id, movementId))
    .get()!;

  const consumed = consumedLast14Days(db, tenantId).get(ingredientId) ?? 0;
  return {
    ingredient: toIngredient(requireIngredient(db, tenantId, ingredientId), consumed),
    movement: {
      id: movement.movement.id,
      ingredientId: movement.movement.ingredientId,
      kind: movement.movement.kind,
      quantityDelta: movement.movement.quantityDelta,
      unitCostCents: movement.movement.unitCostCents,
      orderId: movement.movement.orderId,
      notes: movement.movement.notes,
      createdByName: movement.createdByName ?? null,
      createdAt: movement.movement.createdAt,
    },
  };
}

export function listStockMovements(
  db: AppDatabase,
  tenantId: string,
  ingredientId: string,
  limit = 30,
): StockMovement[] {
  requireIngredient(db, tenantId, ingredientId);
  const rows = db
    .select({ movement: stockMovements, createdByName: users.name })
    .from(stockMovements)
    .leftJoin(users, eq(users.id, stockMovements.createdBy))
    .where(
      and(eq(stockMovements.tenantId, tenantId), eq(stockMovements.ingredientId, ingredientId)),
    )
    .orderBy(desc(stockMovements.createdAt), desc(sql`stock_movements.rowid`))
    .limit(limit)
    .all();

  return rows.map(({ movement, createdByName }) => ({
    id: movement.id,
    ingredientId: movement.ingredientId,
    kind: movement.kind,
    quantityDelta: movement.quantityDelta,
    unitCostCents: movement.unitCostCents,
    orderId: movement.orderId,
    notes: movement.notes,
    createdByName: createdByName ?? null,
    createdAt: movement.createdAt,
  }));
}

/* ------------------------------------------------------------------ */
/* Recetas                                                             */
/* ------------------------------------------------------------------ */

export function getRecipe(db: AppDatabase, tenantId: string, productId: string): Recipe {
  const product = db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.id, productId), eq(products.tenantId, tenantId)))
    .get();
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'El producto no existe');

  const rows = db
    .select({
      ingredientId: recipeItems.ingredientId,
      name: ingredients.name,
      unit: ingredients.unit,
      quantity: recipeItems.quantity,
    })
    .from(recipeItems)
    .innerJoin(ingredients, eq(ingredients.id, recipeItems.ingredientId))
    .where(and(eq(recipeItems.tenantId, tenantId), eq(recipeItems.productId, productId)))
    .orderBy(asc(ingredients.name))
    .all();

  return { productId: product.id, productName: product.name, items: rows };
}

export function setRecipe(
  db: AppDatabase,
  tenantId: string,
  productId: string,
  input: RecipeInput,
): Recipe {
  getRecipe(db, tenantId, productId);

  const unique = new Map<string, number>();
  for (const item of input.items) {
    if (unique.has(item.ingredientId)) {
      throw new HttpError(400, 'DUPLICATE_INGREDIENT', 'Un insumo no puede repetirse en la receta');
    }
    unique.set(item.ingredientId, item.quantity);
  }

  if (unique.size > 0) {
    const ids = [...unique.keys()];
    const found = db
      .select({ id: ingredients.id })
      .from(ingredients)
      .where(and(eq(ingredients.tenantId, tenantId), inArray(ingredients.id, ids)))
      .all();
    if (found.length !== ids.length) {
      throw new HttpError(404, 'INGREDIENT_NOT_FOUND', 'Algún insumo de la receta no existe');
    }
  }

  db.transaction((tx) => {
    tx.delete(recipeItems)
      .where(and(eq(recipeItems.tenantId, tenantId), eq(recipeItems.productId, productId)))
      .run();
    for (const [ingredientId, quantity] of unique) {
      tx.insert(recipeItems)
        .values({ id: createId(), tenantId, productId, ingredientId, quantity })
        .run();
    }
  });

  return getRecipe(db, tenantId, productId);
}

/* ------------------------------------------------------------------ */
/* Descuento automático al cerrar la venta                             */
/* ------------------------------------------------------------------ */

/**
 * Descuenta los insumos de las recetas cuando una mesa se cobra por completo.
 * Es idempotente por pedido: el índice único de ventas lo garantiza.
 */
export function applySaleStock(tx: Tx, tenantId: string, orderId: string): void {
  const existing = tx
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        eq(stockMovements.orderId, orderId),
        eq(stockMovements.kind, 'sale'),
      ),
    )
    .get();
  if (existing) return;

  const rows = tx
    .select({
      ingredientId: recipeItems.ingredientId,
      consumed: sql<number>`sum(${recipeItems.quantity} * ${orderItems.quantity})`,
    })
    .from(orderItems)
    .innerJoin(recipeItems, eq(recipeItems.productId, orderItems.productId))
    .where(
      and(
        eq(orderItems.tenantId, tenantId),
        eq(orderItems.orderId, orderId),
        ne(orderItems.status, 'cancelled'),
        eq(recipeItems.tenantId, tenantId),
      ),
    )
    .groupBy(recipeItems.ingredientId)
    .all();

  for (const row of rows) {
    const delta = -Number(row.consumed);
    if (delta === 0) continue;
    tx.insert(stockMovements)
      .values({
        id: createId(),
        tenantId,
        ingredientId: row.ingredientId,
        kind: 'sale',
        quantityDelta: delta,
        orderId,
      })
      .run();
    tx.update(ingredients)
      .set({ stockQty: sql`${ingredients.stockQty} + ${delta}`, updatedAt: now() })
      .where(eq(ingredients.id, row.ingredientId))
      .run();
  }
}

/** Devuelve el stock si se deshace el cobro y la mesa se reabre. */
export function reverseSaleStock(tx: Tx, tenantId: string, orderId: string): void {
  const sales = tx
    .select()
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.tenantId, tenantId),
        eq(stockMovements.orderId, orderId),
        eq(stockMovements.kind, 'sale'),
      ),
    )
    .all();

  for (const sale of sales) {
    tx.update(ingredients)
      .set({
        stockQty: sql`${ingredients.stockQty} - ${sale.quantityDelta}`,
        updatedAt: now(),
      })
      .where(eq(ingredients.id, sale.ingredientId))
      .run();
    tx.delete(stockMovements).where(eq(stockMovements.id, sale.id)).run();
  }
}
