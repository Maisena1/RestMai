import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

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

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    locationId: text('location_id').references(() => locations.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    username: text('username').notNull(),
    role: text('role', {
      enum: ['owner', 'manager', 'waiter', 'kitchen', 'cashier'],
    }).notNull(),
    /** Hash scrypt del PIN. El PIN en claro nunca se guarda. */
    pinHash: text('pin_hash').notNull(),
    pinSalt: text('pin_salt').notNull(),
    pinLength: integer('pin_length').notNull().default(4),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    lastLoginAt: text('last_login_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('users_tenant_idx').on(table.tenantId),
    uniqueIndex('users_tenant_username_unique').on(table.tenantId, table.username),
  ],
);

export const modifierGroups = sqliteTable(
  'modifier_groups',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    minSelect: integer('min_select').notNull().default(0),
    maxSelect: integer('max_select').notNull().default(1),
    required: integer('required', { mode: 'boolean' }).notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('modifier_groups_tenant_idx').on(table.tenantId),
    uniqueIndex('modifier_groups_tenant_name_unique').on(table.tenantId, table.name),
  ],
);

export const modifiers = sqliteTable(
  'modifiers',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => modifierGroups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    priceCents: integer('price_cents').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    index('modifiers_tenant_idx').on(table.tenantId),
    index('modifiers_group_idx').on(table.groupId),
  ],
);

/** Asociación N:N entre productos y grupos de modificadores reutilizables. */
export const productModifierGroups = sqliteTable(
  'product_modifier_groups',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => modifierGroups.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.groupId] }),
    index('product_modifier_groups_tenant_idx').on(table.tenantId),
    index('product_modifier_groups_group_idx').on(table.groupId),
  ],
);

export type Tenant = typeof tenants.$inferSelect;
export type Location = typeof locations.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type RestaurantTable = typeof tables.$inferSelect;
export type User = typeof users.$inferSelect;
export type ModifierGroup = typeof modifierGroups.$inferSelect;
export type Modifier = typeof modifiers.$inferSelect;
