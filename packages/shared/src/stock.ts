import { z } from 'zod';
import { centsSchema } from './contracts';

/* ------------------------------------------------------------------ */
/* Stock e insumos (Fase 5)                                           */
/* ------------------------------------------------------------------ */

export const ingredientUnitSchema = z.enum(['unit', 'g', 'ml']);
export type IngredientUnit = z.infer<typeof ingredientUnitSchema>;

export const INGREDIENT_UNIT_LABELS: Record<IngredientUnit, string> = {
  unit: 'unidad',
  g: 'g',
  ml: 'ml',
};

/** Cantidades de stock siempre enteras en la unidad del insumo (sin floats). */
export interface Ingredient {
  id: string;
  name: string;
  unit: IngredientUnit;
  stockQty: number;
  minQty: number;
  /** Costo por unidad, opcional, en centavos. */
  costCents: number;
  active: boolean;
  lowStock: boolean;
  /** Consumo de los últimos 14 días (por ventas), en la unidad del insumo. */
  consumed14d: number;
  /** Reposición sugerida para cubrir una semana según ese consumo. */
  suggestedQty: number;
  createdAt: string;
}

export type StockMovementKind = 'purchase' | 'adjustment' | 'count' | 'waste' | 'sale';

export const STOCK_MOVEMENT_LABELS: Record<StockMovementKind, string> = {
  purchase: 'Compra',
  adjustment: 'Ajuste',
  count: 'Conteo físico',
  waste: 'Merma',
  sale: 'Venta',
};

export interface StockMovement {
  id: string;
  ingredientId: string;
  kind: StockMovementKind;
  /** Diferencia aplicada al stock (puede ser negativa). */
  quantityDelta: number;
  unitCostCents: number | null;
  orderId: string | null;
  notes: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface RecipeItem {
  ingredientId: string;
  name: string;
  unit: IngredientUnit;
  quantity: number;
}

export interface Recipe {
  productId: string;
  productName: string;
  items: RecipeItem[];
}

/* ------------------------------------------------------------------ */
/* Validaciones de entrada                                            */
/* ------------------------------------------------------------------ */

const quantitySchema = z.number().int().min(-1_000_000).max(1_000_000);

export const ingredientInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  unit: ingredientUnitSchema,
  minQty: z.number().int().min(0).max(1_000_000).default(0),
  costCents: centsSchema.default(0),
});

export const ingredientUpdateSchema = ingredientInputSchema.partial().extend({
  active: z.boolean().optional(),
});

export const stockMovementInputSchema = z.object({
  kind: z.enum(['purchase', 'adjustment', 'count', 'waste']),
  /**
   * Compra/merma: cantidad positiva. Ajuste: diferencia con signo.
   * Conteo: stock contado total.
   */
  quantity: quantitySchema,
  unitCostCents: centsSchema.optional(),
  notes: z.string().trim().max(300).nullable().optional(),
});

export const recipeInputSchema = z.object({
  items: z
    .array(
      z.object({
        ingredientId: z.uuid(),
        quantity: z.number().int().positive().max(1_000_000),
      }),
    )
    .max(100),
});

export type IngredientInput = z.infer<typeof ingredientInputSchema>;
export type IngredientUpdate = z.infer<typeof ingredientUpdateSchema>;
export type StockMovementInput = z.infer<typeof stockMovementInputSchema>;
export type RecipeInput = z.infer<typeof recipeInputSchema>;

/* ------------------------------------------------------------------ */
/* Cálculos                                                           */
/* ------------------------------------------------------------------ */

/**
 * Reposición sugerida: cubrir una semana de ventas según el promedio de los
 * últimos 14 días; si no alcanza, al menos completar el stock mínimo.
 */
export function suggestedRestockQty(input: {
  stockQty: number;
  minQty: number;
  consumed14d: number;
}): number {
  const weekly = Math.ceil((input.consumed14d / 14) * 7);
  const bySales = weekly - input.stockQty;
  const byMinimum = input.minQty - input.stockQty;
  return Math.max(0, bySales, byMinimum);
}
