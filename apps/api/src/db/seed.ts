import { count } from 'drizzle-orm';
import type { AppDatabase } from './client';
import {
  DEMO_AREAS,
  DEMO_CATEGORIES,
  DEMO_LOCATION,
  DEMO_PRODUCTS,
  DEMO_TABLES,
  DEMO_TENANT,
  categoryId,
  productId,
  tableId,
} from './seed-data';
import { areas, categories, locations, products, tables, tenants } from './schema';

export interface SeedResult {
  categories: number;
  products: number;
  tables: number;
}

/**
 * Carga el local demo. Es idempotente: si los datos ya existen, no duplica.
 */
export function seedDatabase(db: AppDatabase): SeedResult {
  const categoryByKey = new Map(DEMO_CATEGORIES.map((category) => [category.key, category]));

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
  });

  const [categoryCount] = db.select({ value: count() }).from(categories).all();
  const [productCount] = db.select({ value: count() }).from(products).all();
  const [tableCount] = db.select({ value: count() }).from(tables).all();

  return {
    categories: categoryCount?.value ?? 0,
    products: productCount?.value ?? 0,
    tables: tableCount?.value ?? 0,
  };
}
