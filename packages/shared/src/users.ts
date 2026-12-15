import { z } from 'zod';
import type { UserRole } from './contracts';

/** Usuario tal como lo ve la sección de administración de usuarios. */
export interface UserSummary {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export const pinSchema = z.string().regex(/^\d{4}$/, 'El PIN debe tener exactamente 4 dígitos');

/** Reset de PIN: lo único que puede hacer el rol programador. */
export const resetPinSchema = z.object({ pin: pinSchema });

export type ResetPinInput = z.infer<typeof resetPinSchema>;

/* ------------------------------------------------------------------ */
/* Personal del local (dueño/encargado)                               */
/* ------------------------------------------------------------------ */

/** Roles que el dueño puede crear y administrar desde Configuración. */
export const staffRoleSchema = z.enum(['waiter', 'kitchen', 'cashier']);
export type StaffRole = z.infer<typeof staffRoleSchema>;

export const createStaffSchema = z.object({
  name: z.string().trim().min(2).max(80),
  role: staffRoleSchema,
  pin: pinSchema,
});

export const updateStaffSchema = z.object({ active: z.boolean() });

export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
