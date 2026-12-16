import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8');

/**
 * El botón PDF usa la impresión del navegador: con la térmica como impresora
 * predeterminada, el papel tiene que salir solo con el comprobante (sin URL,
 * fecha, título de la página ni menús).
 */
describe('impresión del comprobante', () => {
  it('usa papel de 58 mm sin márgenes (sin encabezados ni pie de página del navegador)', () => {
    expect(css).toMatch(/@page\s*\{[^}]*size:\s*58mm auto;[^}]*margin:\s*0;/s);
  });

  it('en impresión oculta por completo todo lo que no es el comprobante', () => {
    expect(css).toMatch(
      /@media print\s*\{[\s\S]*body \*:not\(:has\(\.receipt-print-area\)\):not\(\.receipt-print-area\):not\(\.receipt-print-area \*\)\s*\{[^}]*display:\s*none\s*!important;/,
    );
    expect(css).toMatch(
      /@media print\s*\{[\s\S]*\.receipt-print-area \.receipt\s*\{[^}]*width:\s*58mm\s*!important;/,
    );
  });
});
