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
    /** Minutos objetivo para preparar una comanda antes de marcarla demorada. */
    prepTargetMinutes: integer('prep_target_minutes').notNull().default(15),
    /** Completo (restaurante) o Lite (cafetería chica, sin cocina). */
    serviceMode: text('service_mode', { enum: ['full', 'lite'] })
      .notNull()
      .default('full'),
    /** Impresora térmica configurada (nombre de cola de Windows). */
    printerName: text('printer_name'),
    /** Imprimir el comprobante no fiscal al saldar la cuenta. */
    autoPrint: integer('auto_print', { mode: 'boolean' }).notNull().default(false),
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
    archivedAt: text('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('tables_tenant_idx').on(table.tenantId),
    index('tables_location_idx').on(table.locationId),
    index('tables_area_idx').on(table.areaId),
    uniqueIndex('tables_location_name_unique')
      .on(table.locationId, table.name)
      .where(sql`${table.archivedAt} is null`),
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
      enum: ['owner', 'manager', 'waiter', 'kitchen', 'cashier', 'programmer'],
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

/* ------------------------------------------------------------------ */
/* Salón y pedidos (Fase 2)                                           */
/* ------------------------------------------------------------------ */

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    locationId: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'restrict' }),
    tableId: text('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'restrict' }),
    status: text('status', { enum: ['open', 'closed', 'cancelled', 'merged'] })
      .notNull()
      .default('open'),
    guestCount: integer('guest_count').notNull().default(2),
    notes: text('notes'),
    openedBy: text('opened_by').references(() => users.id, { onDelete: 'set null' }),
    openedAt: text('opened_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    closedAt: text('closed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('orders_tenant_idx').on(table.tenantId),
    index('orders_table_idx').on(table.tableId),
    index('orders_status_idx').on(table.status),
    // Una mesa no puede tener dos pedidos abiertos al mismo tiempo.
    uniqueIndex('orders_open_table_unique')
      .on(table.tableId)
      .where(sql`${table.status} = 'open'`),
  ],
);

/** Comanda enviada a una estación. La pantalla de cocina (Fase 3) lee esta tabla. */
export const tickets = sqliteTable(
  'tickets',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    tableId: text('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'restrict' }),
    station: text('station', { enum: ['kitchen', 'bar'] }).notNull(),
    /** Número de comanda dentro del pedido. */
    number: integer('number').notNull(),
    status: text('status', { enum: ['pending', 'in_progress', 'ready', 'cancelled'] })
      .notNull()
      .default('pending'),
    sentBy: text('sent_by').references(() => users.id, { onDelete: 'set null' }),
    sentAt: text('sent_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    /** Se completa cuando cocina/barra marca la comanda como lista. */
    readyAt: text('ready_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('tickets_tenant_idx').on(table.tenantId),
    index('tickets_order_idx').on(table.orderId),
    index('tickets_station_idx').on(table.station, table.status),
    uniqueIndex('tickets_order_number_unique').on(table.orderId, table.number),
  ],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    /** Snapshot: el pedido no cambia si después se edita el producto. */
    productName: text('product_name').notNull(),
    basePriceCents: integer('base_price_cents').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    quantity: integer('quantity').notNull().default(1),
    station: text('station', { enum: ['kitchen', 'bar'] }).notNull(),
    notes: text('notes'),
    status: text('status', {
      enum: ['pending', 'new', 'preparing', 'ready', 'delivered', 'cancelled'],
    })
      .notNull()
      .default('pending'),
    /** Null mientras el ítem no se envió a ninguna comanda. */
    ticketId: text('ticket_id').references(() => tickets.id, { onDelete: 'set null' }),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('order_items_tenant_idx').on(table.tenantId),
    index('order_items_order_idx').on(table.orderId),
    index('order_items_ticket_idx').on(table.ticketId),
    index('order_items_product_idx').on(table.productId),
  ],
);

/** Snapshot de los modificadores elegidos para un ítem del pedido. */
export const orderItemModifiers = sqliteTable(
  'order_item_modifiers',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderItemId: text('order_item_id')
      .notNull()
      .references(() => orderItems.id, { onDelete: 'cascade' }),
    modifierId: text('modifier_id').references(() => modifiers.id, {
      onDelete: 'set null',
    }),
    groupId: text('group_id'),
    groupName: text('group_name').notNull(),
    name: text('name').notNull(),
    priceCents: integer('price_cents').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (table) => [
    index('order_item_modifiers_tenant_idx').on(table.tenantId),
    index('order_item_modifiers_item_idx').on(table.orderItemId),
  ],
);

/* ------------------------------------------------------------------ */
/* Caja y cobros (Fase 4)                                              */
/* ------------------------------------------------------------------ */

/**
 * Turno de caja: se abre con un fondo y se cierra con un arqueo.
 * Solo puede haber una sesión abierta por local a la vez.
 */
export const cashSessions = sqliteTable(
  'cash_sessions',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    locationId: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'restrict' }),
    status: text('status', { enum: ['open', 'closed'] })
      .notNull()
      .default('open'),
    openingCents: integer('opening_cents').notNull().default(0),
    openedBy: text('opened_by').references(() => users.id, { onDelete: 'set null' }),
    openedAt: text('opened_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    /** Arqueo: plata contada al cerrar. */
    countedCents: integer('counted_cents'),
    expectedCents: integer('expected_cents'),
    differenceCents: integer('difference_cents'),
    closedBy: text('closed_by').references(() => users.id, { onDelete: 'set null' }),
    closedAt: text('closed_at'),
    notes: text('notes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('cash_sessions_tenant_idx').on(table.tenantId),
    index('cash_sessions_location_idx').on(table.locationId),
    uniqueIndex('cash_sessions_open_location_unique')
      .on(table.locationId)
      .where(sql`${table.status} = 'open'`),
  ],
);

/** Pago registrado contra un pedido, dentro de una sesión de caja. */
export const payments = sqliteTable(
  'payments',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    cashSessionId: text('cash_session_id')
      .notNull()
      .references(() => cashSessions.id, { onDelete: 'restrict' }),
    method: text('method', { enum: ['cash', 'card', 'transfer', 'qr', 'other'] }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    tipCents: integer('tip_cents').notNull().default(0),
    /** Referencia manual: número de cupón, transferencia, QR, etc. */
    reference: text('reference'),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    paidAt: text('paid_at')
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    createdAt: createdAt(),
  },
  (table) => [
    index('payments_tenant_idx').on(table.tenantId),
    index('payments_order_idx').on(table.orderId),
    index('payments_session_idx').on(table.cashSessionId),
  ],
);

/* ------------------------------------------------------------------ */
/* Stock y recetas (Fase 5)                                           */
/* ------------------------------------------------------------------ */

/**
 * Insumo con su stock actual. Las cantidades son enteras en `unit`
 * (unidad, gramos o mililitros): nunca floats.
 */
export const ingredients = sqliteTable(
  'ingredients',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    unit: text('unit', { enum: ['unit', 'g', 'ml'] })
      .notNull()
      .default('unit'),
    stockQty: integer('stock_qty').notNull().default(0),
    minQty: integer('min_qty').notNull().default(0),
    /** Costo por unidad, en centavos. */
    costCents: integer('cost_cents').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('ingredients_tenant_idx').on(table.tenantId),
    uniqueIndex('ingredients_tenant_name_unique').on(table.tenantId, table.name),
  ],
);

/** Qué insumos consume cada producto. */
export const recipeItems = sqliteTable(
  'recipe_items',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    ingredientId: text('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index('recipe_items_tenant_idx').on(table.tenantId),
    index('recipe_items_product_idx').on(table.productId),
    uniqueIndex('recipe_items_product_ingredient_unique').on(table.productId, table.ingredientId),
  ],
);

/** Audit log de todo cambio de stock: compras, ventas, ajustes, mermas y conteos. */
export const stockMovements = sqliteTable(
  'stock_movements',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    ingredientId: text('ingredient_id')
      .notNull()
      .references(() => ingredients.id, { onDelete: 'restrict' }),
    kind: text('kind', {
      enum: ['purchase', 'adjustment', 'count', 'waste', 'sale'],
    }).notNull(),
    /** Diferencia aplicada al stock (puede ser negativa). */
    quantityDelta: integer('quantity_delta').notNull(),
    unitCostCents: integer('unit_cost_cents'),
    orderId: text('order_id').references(() => orders.id, { onDelete: 'set null' }),
    notes: text('notes'),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (table) => [
    index('stock_movements_tenant_idx').on(table.tenantId),
    index('stock_movements_ingredient_idx').on(table.ingredientId),
    index('stock_movements_order_idx').on(table.orderId),
    // Una venta descuenta una sola vez por pedido e insumo.
    uniqueIndex('stock_sale_order_ingredient_unique')
      .on(table.orderId, table.ingredientId)
      .where(sql`${table.kind} = 'sale'`),
  ],
);

/* ------------------------------------------------------------------ */
/* Idempotencia de operaciones offline (Fase 6)                       */
/* ------------------------------------------------------------------ */

/**
 * Registro de operaciones enviadas desde la cola offline. La clave la genera
 * el cliente (operation_id) y el servidor guarda la respuesta para devolverla
 * tal cual si el mismo trabajo se reenvía.
 */
export const idempotencyKeys = sqliteTable(
  'idempotency_keys',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    method: text('method').notNull(),
    path: text('path').notNull(),
    statusCode: integer('status_code'),
    responseBody: text('response_body'),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.key] }),
    index('idempotency_keys_created_idx').on(table.createdAt),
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
export type Order = typeof orders.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type OrderItemModifier = typeof orderItemModifiers.$inferSelect;
