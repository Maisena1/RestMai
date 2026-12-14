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

/** Hora local corta: "21:35". */
export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
}

export function minutesSince(iso: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
}

/** "Hace 5 min", "Hace 1 h 12 min". */
export function formatElapsed(iso: string): string {
  const minutes = minutesSince(iso);
  if (minutes < 1) return 'Recién abierta';
  if (minutes < 60) return `Hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `Hace ${hours} h${rest > 0 ? ` ${rest} min` : ''}`;
}
