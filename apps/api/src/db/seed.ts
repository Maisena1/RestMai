import { count } from 'drizzle-orm';
import type { AppDatabase } from './client';
import { hashPin } from '../auth/pin';
import {
  DEMO_AREAS,
  DEMO_CATEGORIES,
  DEMO_LOCATION,
  DEMO_MODIFIER_GROUPS,
  DEMO_PRODUCTS,
  DEMO_PRODUCT_MODIFIER_GROUPS,
  DEMO_TABLES,
  DEMO_TENANT,
  DEMO_USERS,
  categoryId,
  modifierGroupId,
  modifierId,
  productId,
  tableId,
  userId,
} from './seed-data';
import {
  areas,
  categories,
  locations,
  modifierGroups,
  modifiers,
  productModifierGroups,
  products,
  tables,
  tenants,
  users,
} from './schema';

export interface SeedResult {
  categories: number;
  products: number;
  tables: number;
  users: number;
  modifierGroups: number;
}

/**
 * Carga el local demo. Es idempotente: si los datos ya existen, no duplica.
 */
export function seedDatabase(db: AppDatabase): SeedResult {
  const categoryByKey = new Map(DEMO_CATEGORIES.map((category) => [category.key, category]));

  const groupIndexByKey = new Map(
    DEMO_MODIFIER_GROUPS.map((group, index) => [group.key, index] as const),
  );

  let modifierCursor = 0;
  const modifierRows = DEMO_MODIFIER_GROUPS.flatMap((group, groupIndex) =>
    group.modifiers.map((modifier, modifierIndex) => ({
      id: modifierId(modifierCursor++),
      tenantId: DEMO_TENANT.id,
      groupId: modifierGroupId(groupIndex),
      name: modifier.name,
      priceCents: modifier.priceCents,
      sortOrder: (modifierIndex + 1) * 10,
    })),
  );

  const productIndexByName = new Map(DEMO_PRODUCTS.map((product, index) => [product.name, index]));
  const productGroupRows = Object.entries(DEMO_PRODUCT_MODIFIER_GROUPS).flatMap(
    ([productName, groupKeys]) => {
      const productIndex = productIndexByName.get(productName);
      if (productIndex === undefined) {
        throw new Error(`Producto inexistente en los modificadores demo: ${productName}`);
      }
      return groupKeys.map((groupKey, index) => {
        const groupIndex = groupIndexByKey.get(groupKey);
        if (groupIndex === undefined) {
          throw new Error(`Grupo de modificadores inexistente en el seed: ${groupKey}`);
        }
        return {
          tenantId: DEMO_TENANT.id,
          productId: productId(productIndex),
          groupId: modifierGroupId(groupIndex),
          sortOrder: index * 10,
        };
      });
    },
  );

  db.transaction((tx) => {
    tx.insert(tenants).values(DEMO_TENANT).onConflictDoNothing().run();

    tx.insert(locations).values(DEMO_LOCATION).onConflictDoNothing().run();

    tx.insert(areas)
      .values(
        DEMO_AREAS.map((area) => ({
          id: area.id,
          tenantId: DEMO_TENANT.id,
          locationId: DEMO_LOCATION.id,
          name: area.name,
          sortOrder: area.sortOrder,
        })),
      )
      .onConflictDoNothing()
      .run();

    tx.insert(categories)
      .values(
        DEMO_CATEGORIES.map((category, index) => ({
          id: categoryId(index),
          tenantId: DEMO_TENANT.id,
          name: category.name,
          sortOrder: category.sortOrder,
        })),
      )
      .onConflictDoNothing()
      .run();

    tx.insert(products)
      .values(
        DEMO_PRODUCTS.map((product, index) => {
          const categoryIndex = DEMO_CATEGORIES.findIndex(
            (category) => category.key === product.category,
          );
          const category = categoryByKey.get(product.category);
          if (!category || categoryIndex < 0) {
            throw new Error(`Categoría inexistente en el seed: ${product.category}`);
          }
          return {
            id: productId(index),
            tenantId: DEMO_TENANT.id,
            categoryId: categoryId(categoryIndex),
            name: product.name,
            description: product.description,
            priceCents: product.priceCents,
            station: product.station,
            sortOrder: (index + 1) * 10,
          };
        }),
      )
      .onConflictDoNothing()
      .run();

    tx.insert(tables)
      .values(
        DEMO_TABLES.map((table, index) => ({
          id: tableId(index),
          tenantId: DEMO_TENANT.id,
          locationId: DEMO_LOCATION.id,
          areaId: table.areaId,
          name: table.name,
          seats: table.seats,
        })),
      )
      .onConflictDoNothing()
      .run();

    tx.insert(users)
      .values(
        DEMO_USERS.map((user, index) => {
          const { hash, salt } = hashPin(user.pin);
          return {
            id: userId(index),
            tenantId: DEMO_TENANT.id,
            locationId: DEMO_LOCATION.id,
            name: user.name,
            username: user.username,
            role: user.role,
            pinHash: hash,
            pinSalt: salt,
            pinLength: user.pin.length,
          };
        }),
      )
      .onConflictDoNothing()
      .run();

    tx.insert(modifierGroups)
      .values(
        DEMO_MODIFIER_GROUPS.map((group, index) => ({
          id: modifierGroupId(index),
          tenantId: DEMO_TENANT.id,
          name: group.name,
          minSelect: group.minSelect,
          maxSelect: group.maxSelect,
          required: group.required,
          sortOrder: group.sortOrder,
        })),
      )
      .onConflictDoNothing()
      .run();

    if (modifierRows.length > 0) {
      tx.insert(modifiers).values(modifierRows).onConflictDoNothing().run();
    }

    if (productGroupRows.length > 0) {
      tx.insert(productModifierGroups).values(productGroupRows).onConflictDoNothing().run();
    }
  });

  const [categoryCount] = db.select({ value: count() }).from(categories).all();
  const [productCount] = db.select({ value: count() }).from(products).all();
  const [tableCount] = db.select({ value: count() }).from(tables).all();
  const [userCount] = db.select({ value: count() }).from(users).all();
  const [modifierGroupCount] = db.select({ value: count() }).from(modifierGroups).all();

  return {
    categories: categoryCount?.value ?? 0,
    products: productCount?.value ?? 0,
    tables: tableCount?.value ?? 0,
    users: userCount?.value ?? 0,
    modifierGroups: modifierGroupCount?.value ?? 0,
  };
}
