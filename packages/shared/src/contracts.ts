import { z } from 'zod';

/** UUID v4 generado en el cliente para poder crear datos offline. */
export const uuidSchema = z.uuid();
export type Uuid = z.infer<typeof uuidSchema>;

export const stationSchema = z.enum(['kitchen', 'bar']);
export type Station = z.infer<typeof stationSchema>;

export const userRoleSchema = z.enum([
  'owner',
  'manager',
  'waiter',
  'kitchen',
  'cashier',
  'programmer',
]);
export type UserRole = z.infer<typeof userRoleSchema>;

export const tableStatusSchema = z.enum(['free', 'occupied', 'delayed', 'bill_requested']);
export type TableStatus = z.infer<typeof tableStatusSchema>;

export const orderItemStatusSchema = z.enum([
  'pending',
  'new',
  'preparing',
  'ready',
  'delivered',
  'cancelled',
]);
export type OrderItemStatus = z.infer<typeof orderItemStatusSchema>;

export const paymentMethodSchema = z.enum(['cash', 'card', 'transfer', 'qr', 'other']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

/** Importe en centavos: entero, nunca float. */
export const centsSchema = z.number().int().nonnegative();

/** Fecha ISO 8601 en UTC, tal como se persiste en SQLite. */
export const isoDateSchema = z.iso.datetime();

export const moneyInputSchema = z.object({
  priceCents: centsSchema,
  quantity: z.number().int().positive(),
  modifiers: z
    .array(z.object({ id: uuidSchema, priceCents: centsSchema }))
    .optional()
    .default([]),
  note: z.string().max(500).optional(),
});

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'error']),
  service: z.string(),
  version: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: isoDateSchema,
  database: z.object({
    status: z.enum(['ok', 'error']),
    engine: z.literal('sqlite'),
    journalMode: z.string(),
    foreignKeys: z.boolean(),
  }),
  seed: z
    .object({
      categories: z.number().int().nonnegative(),
      products: z.number().int().nonnegative(),
      tables: z.number().int().nonnegative(),
      users: z.number().int().nonnegative(),
      modifierGroups: z.number().int().nonnegative(),
    })
    .nullable(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;
