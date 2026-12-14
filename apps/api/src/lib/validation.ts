import type { ZodType } from 'zod';
import { idParamSchema } from '@restmai/shared';
import { HttpError } from './errors';

/**
 * Valida datos con Zod y lanza un 400 con el detalle de los campos inválidos.
 */
export function parseWith<T>(schema: ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Revisá los datos ingresados',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    );
  }
  return result.data;
}

export function parseIdParam(params: unknown): string {
  return parseWith(idParamSchema, params).id;
}
