import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8');

/**
 * Guarda del tema oscuro: los colores de superficie y texto salen de variables.
 * Si aparece un blanco o negro fijo fuera de los bloques de tema (y del
 * comprobante, que es papel), el modo oscuro vuelve a romperse.
 */
describe('tema claro/oscuro', () => {
  it('define las variables en ambos temas', () => {
    expect(css).toMatch(/:root\s*\{[^}]*--field-bg:/s);
    expect(css).toMatch(/:root\[data-theme='dark'\]\s*\{[^}]*--field-bg:/s);
    expect(css).toMatch(/:root\[data-theme='dark'\]\s*\{[^}]*--card-bg:/s);
  });

  it('no deja blancos ni negros fijos fuera de los temas y del comprobante', () => {
    const withoutThemes = css
      .replace(/:root\s*\{[^}]*\}/gs, '')
      .replace(/:root\[data-theme='dark'\]\s*\{[^}]*\}/gs, '');
    // El comprobante es papel (siempre blanco y negro), también en modo oscuro.
    const withoutReceipt = withoutThemes
      .replace(/@media print\s*\{[\s\S]*?\n\}\n/, '')
      .replace(/\.receipt\s*\{[^}]*\}/gs, '');

    const offenders = [
      ...withoutReceipt.matchAll(/background:\s*(#fff\b|#ffffff|white)\b/gi),
      ...withoutReceipt.matchAll(/color:\s*#(111|000)\b/gi),
    ].map((match) => match[0]);

    expect(offenders).toEqual([]);
  });
});
