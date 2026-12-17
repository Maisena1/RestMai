import { z } from 'zod';
import type { OrderItemStatus, Station, TableStatus } from './contracts';

/* ------------------------------------------------------------------ */
/* Modelos de respuesta                                                */
/* ------------------------------------------------------------------ */

export type OrderStatus = 'open' | 'closed' | 'cancelled' | 'merged';
export type TicketStatus = 'pending' | 'in_progress' | 'ready' | 'cancelled';

export interface OrderItemModifier {
  id: string;
  modifierId: string | null;
  groupName: string;
  name: string;
  priceCents: number;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  quantity: number;
  basePriceCents: number;
  /** Precio unitario con los modificadores ya sumados. */
  unitPriceCents: number;
  totalCents: number;
  station: Station;
  notes: string | null;
  status: OrderItemStatus;
  ticketId: string | null;
  modifiers: OrderItemModifier[];
  createdAt: string;
}

/** Comanda: lo que se envía a una estación. En Fase 3 la consume la pantalla de cocina. */
export interface Ticket {
  id: string;
  orderId: string;
  tableId: string;
  tableName: string;
  station: Station;
  number: number;
  status: TicketStatus;
  sentAt: string;
  sentByName: string | null;
  items: OrderItem[];
}

export interface Order {
  id: string;
  tenantId: string;
  locationId: string;
  tableId: string;
  tableName: string;
  status: OrderStatus;
  guestCount: number;
  notes: string | null;
  openedAt: string;
  closedAt: string | null;
  openedByName: string | null;
  items: OrderItem[];
  tickets: Ticket[];
  itemCount: number;
  subtotalCents: number;
  totalCents: number;
}

export interface OpenOrderSummary {
  id: string;
  tableId: string;
  status: OrderStatus;
  guestCount: number;
  openedAt: string;
  itemCount: number;
  totalCents: number;
  pendingItemCount: number;
}

export interface TableWithOrder {
  id: string;
  areaId: string;
  name: string;
  seats: number;
  status: TableStatus;
  openOrder: OpenOrderSummary | null;
}

export interface AreaWithTables {
  id: string;
  name: string;
  sortOrder: number;
  tables: TableWithOrder[];
}

export interface FrequentProduct {
  productId: string;
  name: string;
  quantity: number;
}

/* ------------------------------------------------------------------ */
/* Validaciones de entrada                                             */
/* ------------------------------------------------------------------ */

export const openOrderSchema = z.object({
  tableId: z.uuid(),
  guestCount: z.number().int().min(1).max(50).default(2),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const addOrderItemSchema = z.object({
  productId: z.uuid(),
  quantity: z.number().int().min(1).max(99).default(1),
  notes: z.string().trim().max(200).nullable().optional(),
  modifierIds: z.array(z.uuid()).max(30).default([]),
});

export const updateOrderItemSchema = z
  .object({
    quantity: z.number().int().min(1).max(99).optional(),
    notes: z.string().trim().max(200).nullable().optional(),
  })
  .refine((value) => value.quantity !== undefined || value.notes !== undefined, {
    message: 'Indicá una cantidad o una nota',
  });

export const moveOrderSchema = z.object({ tableId: z.uuid() });

export const mergeOrdersSchema = z.object({ sourceOrderId: z.uuid() });

export const orderItemParamsSchema = z.object({ id: z.uuid(), itemId: z.uuid() });

/* ------------------------------------------------------------------ */
/* Salón: áreas y mesas                                                */
/* ------------------------------------------------------------------ */

const tableFieldsSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(40),
  seats: z.number().int().min(1, 'La mesa necesita al menos un cubierto').max(50),
  areaId: z.uuid(),
});

export const tableInputSchema = tableFieldsSchema.extend({
  seats: tableFieldsSchema.shape.seats.default(4),
});

export const tableUpdateSchema = tableFieldsSchema.partial().refine((value) => {
  return Object.keys(value).length > 0;
}, 'Indicá al menos un campo para actualizar');

const areaFieldsSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(40),
  sortOrder: z.number().int().min(0).max(100_000),
});

export const areaInputSchema = areaFieldsSchema.extend({
  sortOrder: areaFieldsSchema.shape.sortOrder.default(0),
});

export const areaUpdateSchema = areaFieldsSchema.partial().refine((value) => {
  return Object.keys(value).length > 0;
}, 'Indicá al menos un campo para actualizar');

export type OpenOrderInput = z.infer<typeof openOrderSchema>;
export type AddOrderItemInput = z.infer<typeof addOrderItemSchema>;
export type UpdateOrderItemInput = z.infer<typeof updateOrderItemSchema>;
export type MoveOrderInput = z.infer<typeof moveOrderSchema>;
export type MergeOrdersInput = z.infer<typeof mergeOrdersSchema>;
export type TableInput = z.infer<typeof tableInputSchema>;
export type TableUpdate = z.infer<typeof tableUpdateSchema>;
export type AreaInput = z.infer<typeof areaInputSchema>;
export type AreaUpdate = z.infer<typeof areaUpdateSchema>;
