import { pesosToCents } from '@restmai/shared';

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/** Convierte centavos a un texto editable en pesos: 1650000 -> "16500,00". */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

/** Parsea el precio escrito por el usuario. Devuelve null si está vacío o es inválido. */
export function parsePriceInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Acepta "16500" y "16500,50". Con ambos separadores, los puntos son de miles.
  const normalized =
    trimmed.includes(',') && trimmed.includes('.') ? trimmed.replace(/\./g, '') : trimmed;
  try {
    const cents = pesosToCents(normalized);
    return cents >= 0 ? cents : null;
  } catch {
    return null;
  }
}
