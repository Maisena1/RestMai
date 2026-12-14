import { z } from 'zod';

/** Modo de operación del local (Fase 9). */
export const serviceModeSchema = z.enum(['full', 'lite']);
export type ServiceMode = z.infer<typeof serviceModeSchema>;

export const SERVICE_MODE_LABELS: Record<ServiceMode, string> = {
  full: 'Completo',
  lite: 'Lite',
};

export const SERVICE_MODE_DESCRIPTIONS: Record<ServiceMode, string> = {
  full: 'Salón, cocina, barra, caja y todo el sistema.',
  lite: 'Para cafeterías chicas: sin cocina, pedido directo en la mesa y cobro simple.',
};
