import { z } from 'zod';
import type { Station, UserRole } from './contracts';

/* ------------------------------------------------------------------ */
/* Modelos de respuesta                                                */
/* ------------------------------------------------------------------ */

export interface Category {
  id: string;
  tenantId: string;
  name: string;
  sortOrder: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Modifier {
  id: string;
  tenantId: string;
  groupId: string;
  name: string;
  priceCents: number;
  active: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface ModifierGroup {
  id: string;
  tenantId: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  required: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  modifiers: Modifier[];
}

export interface Product {
  id: string;
  tenantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  priceCents: number;
  station: Station;
  active: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  modifierGroups: ModifierGroup[];
}

export interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  products: Product[];
}

export interface StaffMember {
  id: string;
  name: string;
  role: UserRole;
}

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
  tenantId: string;
  locationId: string | null;
}

export interface LoginResult {
  token: string;
  user: AuthUser;
}

/* ------------------------------------------------------------------ */
/* Validaciones de entrada                                             */
/* ------------------------------------------------------------------ */

const nameSchema = z.string().trim().min(1, 'El nombre es obligatorio').max(120);
const sortOrderSchema = z.number().int().min(0).max(100_000);

export const categoryInputSchema = z.object({
  name: nameSchema.max(60),
  sortOrder: sortOrderSchema.default(0),
  active: z.boolean().default(true),
});

export const categoryUpdateSchema = categoryInputSchema.partial();

export const modifierInputSchema = z.object({
  name: nameSchema.max(80),
  priceCents: z.number().int().nonnegative().max(100_000_000).default(0),
  active: z.boolean().default(true),
  sortOrder: sortOrderSchema.default(0),
});

const modifierGroupBaseSchema = z.object({
  name: nameSchema.max(80),
  minSelect: z.number().int().min(0).max(50).default(0),
  maxSelect: z.number().int().min(1).max(50).default(1),
  required: z.boolean().default(false),
  sortOrder: sortOrderSchema.default(0),
  modifiers: z.array(modifierInputSchema).max(50).default([]),
});

export const modifierGroupInputSchema = modifierGroupBaseSchema.superRefine((value, context) => {
  if (value.maxSelect < value.minSelect) {
    context.addIssue({
      code: 'custom',
      path: ['maxSelect'],
      message: 'El máximo no puede ser menor que el mínimo',
    });
  }
  if (value.required && value.minSelect < 1) {
    context.addIssue({
      code: 'custom',
      path: ['minSelect'],
      message: 'Un grupo obligatorio debe pedir al menos una opción',
    });
  }
});

export const modifierGroupUpdateSchema = modifierGroupBaseSchema.partial();

export const productInputSchema = z.object({
  name: nameSchema.max(100),
  description: z.string().trim().max(500).nullable().optional(),
  categoryId: z.uuid(),
  priceCents: z.number().int().nonnegative().max(100_000_000),
  station: z.enum(['kitchen', 'bar']),
  active: z.boolean().default(true),
  sortOrder: sortOrderSchema.default(0),
  modifierGroupIds: z.array(z.uuid()).max(30).default([]),
});

export const productUpdateSchema = productInputSchema.partial();

export const loginInputSchema = z.object({
  userId: z.uuid(),
  pin: z.string().regex(/^\d{4}$/, 'El PIN debe tener 4 dígitos'),
});

export const idParamSchema = z.object({ id: z.uuid() });

export type CategoryInput = z.infer<typeof categoryInputSchema>;
export type CategoryUpdate = z.infer<typeof categoryUpdateSchema>;
export type ModifierInput = z.infer<typeof modifierInputSchema>;
export type ModifierGroupInput = z.infer<typeof modifierGroupInputSchema>;
export type ModifierGroupUpdate = z.infer<typeof modifierGroupUpdateSchema>;
export type ProductInput = z.infer<typeof productInputSchema>;
export type ProductUpdate = z.infer<typeof productUpdateSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;
