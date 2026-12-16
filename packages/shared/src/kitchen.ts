import { z } from 'zod';
import type { Station } from './contracts';
import type { OrderItem, TicketStatus } from './orders';
import { serviceModeSchema, type ServiceMode } from './settings';

/* ------------------------------------------------------------------ */
/* Pantalla de cocina (Fase 3)                                        */
/* ------------------------------------------------------------------ */

export interface KitchenTicket {
  id: string;
  orderId: string;
  tableId: string;
  tableName: string;
  station: Station;
  number: number;
  status: Extract<TicketStatus, 'pending' | 'in_progress' | 'ready'>;
  sentAt: string;
  sentByName: string | null;
  guestCount: number;
  /** Minutos objetivo del local para esta comanda. */
  targetMinutes: number;
  items: OrderItem[];
}

export interface KitchenBoard {
  station: Station;
  generatedAt: string;
  tickets: KitchenTicket[];
}

/** Ajustes del local que se pueden editar desde la app. */
export interface LocationSettings {
  locationId: string;
  locationName: string;
  prepTargetMinutes: number;
  /** Completo (restaurante) o Lite (cafetería chica). */
  serviceMode: ServiceMode;
  /** Nombre de la impresora instalada en la PC de la API (null = sin impresora). */
  printerName: string | null;
  /** Imprimir el comprobante apenas se salda la cuenta. */
  autoPrint: boolean;
}

export const updateSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    prepTargetMinutes: z.number().int().min(1).max(120).optional(),
    serviceMode: serviceModeSchema.optional(),
    printerName: z.string().trim().min(1).max(120).nullable().optional(),
    autoPrint: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.prepTargetMinutes !== undefined ||
      value.serviceMode !== undefined ||
      value.printerName !== undefined ||
      value.autoPrint !== undefined,
    {
      message: 'Indicá al menos un ajuste',
    },
  );

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

/* ------------------------------------------------------------------ */
/* Eventos en tiempo real                                             */
/* ------------------------------------------------------------------ */

/**
 * Eventos que la API empuja por WebSocket. Los clientes no confían en el
 * contenido para calcular plata: solo lo usan para refrescar o avisar.
 */
export interface TicketReadyItem {
  name: string;
  quantity: number;
  notes: string | null;
}

export type RealtimeEvent =
  | { type: 'tables.updated'; at: string }
  | { type: 'order.updated'; orderId: string; at: string }
  | { type: 'kitchen.updated'; at: string }
  | { type: 'cash.updated'; at: string }
  | {
      type: 'ticket.ready';
      ticketId: string;
      orderId: string;
      tableId: string;
      tableName: string;
      station: Station;
      number: number;
      items: TicketReadyItem[];
      at: string;
    };
