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
