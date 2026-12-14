import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  createId,
  type Category,
  type CategoryInput,
  type CategoryUpdate,
  type MenuCategory,
  type ModifierGroup,
  type ModifierInput,
  type ModifierGroupInput,
  type ModifierGroupUpdate,
  type Product,
  type ProductInput,
  type ProductUpdate,
} from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import {
  categories,
  modifierGroups,
  modifiers,
  productModifierGroups,
  products,
} from '../db/schema';
import { HttpError, isUniqueConstraintError } from '../lib/errors';

export type ModifierGroupWithModifiers = ModifierGroup;
export type ProductWithModifiers = Product;

const now = (): string => new Date().toISOString();

function duplicateNameError(): HttpError {
  return new HttpError(409, 'DUPLICATE_NAME', 'Ya existe un registro con ese nombre');
}

/* ------------------------------------------------------------------ */
/* Categorías                                                          */
/* ------------------------------------------------------------------ */

export function listCategories(
  db: AppDatabase,
  tenantId: string,
  options: { includeInactive?: boolean } = {},
): Category[] {
  const where = options.includeInactive
    ? eq(categories.tenantId, tenantId)
    : and(eq(categories.tenantId, tenantId), eq(categories.active, true));

  return db
    .select()
    .from(categories)
    .where(where)
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();
}

export function createCategory(db: AppDatabase, tenantId: string, input: CategoryInput): Category {
  try {
    return db
      .insert(categories)
      .values({
        id: createId(),
        tenantId,
        name: input.name,
        sortOrder: input.sortOrder,
        active: input.active,
      })
      .returning()
      .get();
  } catch (error) {
    if (isUniqueConstraintError(error)) throw duplicateNameError();
    throw error;
  }
}

export function updateCategory(
  db: AppDatabase,
  tenantId: string,
  id: string,
  input: CategoryUpdate,
): Category {
  try {
    const row = db
      .update(categories)
      .set({ ...input, updatedAt: now() })
      .where(and(eq(categories.id, id), eq(categories.tenantId, tenantId)))
      .returning()
      .get();
    if (!row) throw new HttpError(404, 'CATEGORY_NOT_FOUND', 'La categoría no existe');
    return row;
  } catch (error) {
    if (isUniqueConstraintError(error)) throw duplicateNameError();
    throw error;
  }
}

export function countProductsInCategory(db: AppDatabase, tenantId: string, id: string): number {
  const [row] = db
    .select({ value: sql<number>`count(*)` })
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.categoryId, id)))
    .all();
  return Number(row?.value ?? 0);
}

export function deleteCategory(db: AppDatabase, tenantId: string, id: string): void {
  const result = db
    .delete(categories)
    .where(and(eq(categories.id, id), eq(categories.tenantId, tenantId)))
    .run();
  if (result.changes === 0) {
    throw new HttpError(404, 'CATEGORY_NOT_FOUND', 'La categoría no existe');
  }
}

/* ------------------------------------------------------------------ */
/* Grupos de modificadores                                             */
/* ------------------------------------------------------------------ */

function loadModifierGroups(
  db: AppDatabase,
  tenantId: string,
  options: { ids?: string[] } = {},
): ModifierGroupWithModifiers[] {
  const groupWhere = options.ids
    ? and(eq(modifierGroups.tenantId, tenantId), inArray(modifierGroups.id, options.ids))
    : eq(modifierGroups.tenantId, tenantId);

  const groups = db
    .select()
    .from(modifierGroups)
    .where(groupWhere)
    .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.name))
    .all();

  if (groups.length === 0) return [];

  const groupIds = groups.map((group) => group.id);
  const modifierRows = db
    .select()
    .from(modifiers)
    .where(and(eq(modifiers.tenantId, tenantId), inArray(modifiers.groupId, groupIds)))
    .orderBy(asc(modifiers.sortOrder), asc(modifiers.name))
    .all();

  const modifiersByGroup = new Map<string, typeof modifierRows>();
  for (const modifier of modifierRows) {
    const list = modifiersByGroup.get(modifier.groupId) ?? [];
    list.push(modifier);
    modifiersByGroup.set(modifier.groupId, list);
  }

  return groups.map((group) => ({
    ...group,
    modifiers: modifiersByGroup.get(group.id) ?? [],
  }));
}

export function listModifierGroups(
  db: AppDatabase,
  tenantId: string,
): ModifierGroupWithModifiers[] {
  return loadModifierGroups(db, tenantId);
}

export function getModifierGroup(
  db: AppDatabase,
  tenantId: string,
  id: string,
): ModifierGroupWithModifiers {
  const [group] = loadModifierGroups(db, tenantId, { ids: [id] });
  if (!group) {
    throw new HttpError(404, 'MODIFIER_GROUP_NOT_FOUND', 'El grupo de modificadores no existe');
  }
  return group;
}

function buildModifierRows(
  tenantId: string,
  groupId: string,
  inputModifiers: readonly ModifierInput[],
) {
  return inputModifiers.map((modifier, index) => ({
    id: createId(),
    tenantId,
    groupId,
    name: modifier.name,
    priceCents: modifier.priceCents,
    active: modifier.active,
    sortOrder: modifier.sortOrder || (index + 1) * 10,
  }));
}

export function createModifierGroup(
  db: AppDatabase,
  tenantId: string,
  input: ModifierGroupInput,
): ModifierGroupWithModifiers {
  const groupId = createId();
  try {
    db.transaction((tx) => {
      tx.insert(modifierGroups)
        .values({
          id: groupId,
          tenantId,
          name: input.name,
          minSelect: input.minSelect,
          maxSelect: input.maxSelect,
          required: input.required,
          sortOrder: input.sortOrder,
        })
        .run();

      if (input.modifiers.length > 0) {
        tx.insert(modifiers)
          .values(buildModifierRows(tenantId, groupId, input.modifiers))
          .run();
      }
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw duplicateNameError();
    throw error;
  }
  return getModifierGroup(db, tenantId, groupId);
}

export function updateModifierGroup(
  db: AppDatabase,
  tenantId: string,
  id: string,
  input: ModifierGroupUpdate,
): ModifierGroupWithModifiers {
  const existing = getModifierGroup(db, tenantId, id);

  const effective = {
    minSelect: input.minSelect ?? existing.minSelect,
    maxSelect: input.maxSelect ?? existing.maxSelect,
    required: input.required ?? existing.required,
  };
  if (effective.maxSelect < effective.minSelect) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'El máximo no puede ser menor que el mínimo');
  }
  if (effective.required && effective.minSelect < 1) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Un grupo obligatorio debe pedir al menos una opción',
    );
  }

  try {
    db.transaction((tx) => {
      tx.update(modifierGroups)
        .set({
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.minSelect !== undefined ? { minSelect: input.minSelect } : {}),
          ...(input.maxSelect !== undefined ? { maxSelect: input.maxSelect } : {}),
          ...(input.required !== undefined ? { required: input.required } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          updatedAt: now(),
        })
        .where(and(eq(modifierGroups.id, id), eq(modifierGroups.tenantId, tenantId)))
        .run();

      if (input.modifiers !== undefined) {
        tx.delete(modifiers)
          .where(and(eq(modifiers.groupId, id), eq(modifiers.tenantId, tenantId)))
          .run();
        if (input.modifiers.length > 0) {
          tx.insert(modifiers)
            .values(buildModifierRows(tenantId, id, input.modifiers))
            .run();
        }
      }
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) throw duplicateNameError();
    throw error;
  }

  return getModifierGroup(db, tenantId, id);
}

export function deleteModifierGroup(db: AppDatabase, tenantId: string, id: string): void {
  const result = db
    .delete(modifierGroups)
    .where(and(eq(modifierGroups.id, id), eq(modifierGroups.tenantId, tenantId)))
    .run();
  if (result.changes === 0) {
    throw new HttpError(404, 'MODIFIER_GROUP_NOT_FOUND', 'El grupo de modificadores no existe');
  }
}

/* ------------------------------------------------------------------ */
/* Productos                                                           */
/* ------------------------------------------------------------------ */

function attachModifierGroups(
  db: AppDatabase,
  tenantId: string,
  productRows: (typeof products.$inferSelect)[],
): ProductWithModifiers[] {
  if (productRows.length === 0) return [];

  const productIds = productRows.map((product) => product.id);
  const links = db
    .select({
      productId: productModifierGroups.productId,
      groupId: productModifierGroups.groupId,
      sortOrder: productModifierGroups.sortOrder,
    })
    .from(productModifierGroups)
    .where(
      and(
        eq(productModifierGroups.tenantId, tenantId),
        inArray(productModifierGroups.productId, productIds),
      ),
    )
    .orderBy(asc(productModifierGroups.sortOrder))
    .all();

  const groups = loadModifierGroups(db, tenantId);
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const groupsByProduct = new Map<string, ModifierGroupWithModifiers[]>();

  for (const link of links) {
    const group = groupById.get(link.groupId);
    if (!group) continue;
    const list = groupsByProduct.get(link.productId) ?? [];
    list.push(group);
    groupsByProduct.set(link.productId, list);
  }

  return productRows.map((product) => ({
    ...product,
    modifierGroups: groupsByProduct.get(product.id) ?? [],
  }));
}

function assertCategoryExists(db: AppDatabase, tenantId: string, categoryId: string): void {
  const category = db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), eq(categories.tenantId, tenantId)))
    .get();
  if (!category) {
    throw new HttpError(400, 'INVALID_CATEGORY', 'La categoría elegida no existe');
  }
}

function assertModifierGroupsExist(
  db: AppDatabase,
  tenantId: string,
  groupIds: readonly string[],
): void {
  if (groupIds.length === 0) return;
  const found = db
    .select({ id: modifierGroups.id })
    .from(modifierGroups)
    .where(and(eq(modifierGroups.tenantId, tenantId), inArray(modifierGroups.id, groupIds)))
    .all();
  if (found.length !== new Set(groupIds).size) {
    throw new HttpError(400, 'INVALID_MODIFIER_GROUP', 'Algún grupo de modificadores no existe');
  }
}

export function listProducts(
  db: AppDatabase,
  tenantId: string,
  options: { includeInactive?: boolean; categoryId?: string } = {},
): ProductWithModifiers[] {
  const conditions = [eq(products.tenantId, tenantId)];
  if (!options.includeInactive) conditions.push(eq(products.active, true));
  if (options.categoryId) conditions.push(eq(products.categoryId, options.categoryId));

  const rows = db
    .select()
    .from(products)
    .where(and(...conditions))
    .orderBy(asc(products.sortOrder), asc(products.name))
    .all();

  return attachModifierGroups(db, tenantId, rows);
}

export function getProduct(db: AppDatabase, tenantId: string, id: string): ProductWithModifiers {
  const row = db
    .select()
    .from(products)
    .where(and(eq(products.id, id), eq(products.tenantId, tenantId)))
    .get();
  if (!row) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'El producto no existe');
  return attachModifierGroups(db, tenantId, [row])[0]!;
}

export function createProduct(
  db: AppDatabase,
  tenantId: string,
  input: ProductInput,
): ProductWithModifiers {
  assertCategoryExists(db, tenantId, input.categoryId);
  assertModifierGroupsExist(db, tenantId, input.modifierGroupIds);

  const productId = createId();
  db.transaction((tx) => {
    tx.insert(products)
      .values({
        id: productId,
        tenantId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description ?? null,
        priceCents: input.priceCents,
        station: input.station,
        active: input.active,
        sortOrder: input.sortOrder,
      })
      .run();

    if (input.modifierGroupIds.length > 0) {
      const uniqueGroupIds = [...new Set(input.modifierGroupIds)];
      tx.insert(productModifierGroups)
        .values(
          uniqueGroupIds.map((groupId, index) => ({
            tenantId,
            productId,
            groupId,
            sortOrder: index * 10,
          })),
        )
        .run();
    }
  });

  return getProduct(db, tenantId, productId);
}

export function updateProduct(
  db: AppDatabase,
  tenantId: string,
  id: string,
  input: ProductUpdate,
): ProductWithModifiers {
  getProduct(db, tenantId, id);

  if (input.categoryId !== undefined) {
    assertCategoryExists(db, tenantId, input.categoryId);
  }
  if (input.modifierGroupIds !== undefined) {
    assertModifierGroupsExist(db, tenantId, input.modifierGroupIds);
  }

  db.transaction((tx) => {
    tx.update(products)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
        ...(input.station !== undefined ? { station: input.station } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        updatedAt: now(),
      })
      .where(and(eq(products.id, id), eq(products.tenantId, tenantId)))
      .run();

    if (input.modifierGroupIds !== undefined) {
      tx.delete(productModifierGroups)
        .where(
          and(
            eq(productModifierGroups.productId, id),
            eq(productModifierGroups.tenantId, tenantId),
          ),
        )
        .run();
      if (input.modifierGroupIds.length > 0) {
        const uniqueGroupIds = [...new Set(input.modifierGroupIds)];
        tx.insert(productModifierGroups)
          .values(
            uniqueGroupIds.map((groupId, index) => ({
              tenantId,
              productId: id,
              groupId,
              sortOrder: index * 10,
            })),
          )
          .run();
      }
    }
  });

  return getProduct(db, tenantId, id);
}

export function deleteProduct(db: AppDatabase, tenantId: string, id: string): void {
  const result = db
    .delete(products)
    .where(and(eq(products.id, id), eq(products.tenantId, tenantId)))
    .run();
  if (result.changes === 0) {
    throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'El producto no existe');
  }
}

/* ------------------------------------------------------------------ */
/* Menú del mozo                                                       */
/* ------------------------------------------------------------------ */

export function getMenu(db: AppDatabase, tenantId: string): MenuCategory[] {
  const categoryRows = db
    .select()
    .from(categories)
    .where(and(eq(categories.tenantId, tenantId), eq(categories.active, true)))
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();

  const productRows = db
    .select()
    .from(products)
    .where(and(eq(products.tenantId, tenantId), eq(products.active, true)))
    .orderBy(asc(products.sortOrder), asc(products.name))
    .all();

  const productsWithModifiers = attachModifierGroups(db, tenantId, productRows);
  const byCategory = new Map<string, ProductWithModifiers[]>();
  for (const product of productsWithModifiers) {
    const list = byCategory.get(product.categoryId) ?? [];
    list.push(product);
    byCategory.set(product.categoryId, list);
  }

  return categoryRows
    .map((category) => ({
      id: category.id,
      name: category.name,
      sortOrder: category.sortOrder,
      products: byCategory.get(category.id) ?? [],
    }))
    .filter((category) => category.products.length > 0);
}
