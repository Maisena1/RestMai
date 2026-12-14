import { sql } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Esquema SQLite.
 *
 * Convenciones:
 * - IDs UUID como texto, generados en el cliente (permite altas offline).
 * - Fechas ISO 8601 UTC como texto.
 * - Dinero en centavos: enteros, nunca floats.
 * - Todas las tablas de negocio llevan tenant_id desde el día uno.
 * - JSON se guarda como texto (sin tipos específicos de Postgres).
 */

const createdAt = () =>
  text('created_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

const updatedAt = () =>
  text('updated_at')
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`);

export const tenants = sqliteTable(
  'tenants',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex('tenants_slug_unique').on(table.slug)],
);

export const locations = sqliteTable(
  'locations',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    address: text('address'),
    timezone: text('timezone').notNull().default('America/Argentina/Buenos_Aires'),
    createdAt: createdAt(),
  },
  (table) => [index('locations_tenant_idx').on(table.tenantId)],
);

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('categories_tenant_idx').on(table.tenantId),
    uniqueIndex('categories_tenant_name_unique').on(table.tenantId, table.name),
  ],
);

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    /** Precio de venta al público, en centavos. */
    priceCents: integer('price_cents').notNull(),
    station: text('station', { enum: ['kitchen', 'bar'] })
      .notNull()
      .default('kitchen'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('products_tenant_idx').on(table.tenantId),
    index('products_category_idx').on(table.categoryId),
  ],
);

export const areas = sqliteTable(
  'areas',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    locationId: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    index('areas_tenant_idx').on(table.tenantId),
    index('areas_location_idx').on(table.locationId),
  ],
);

export const tables = sqliteTable(
  'tables',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    locationId: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    areaId: text('area_id')
      .notNull()
      .references(() => areas.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    seats: integer('seats').notNull().default(4),
    status: text('status', {
      enum: ['free', 'occupied', 'delayed', 'bill_requested'],
    })
      .notNull()
      .default('free'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('tables_tenant_idx').on(table.tenantId),
    index('tables_location_idx').on(table.locationId),
    index('tables_area_idx').on(table.areaId),
    uniqueIndex('tables_location_name_unique').on(table.locationId, table.name),
  ],
);

export type Tenant = typeof tenants.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type RestaurantTable = typeof tables.$inferSelect;
