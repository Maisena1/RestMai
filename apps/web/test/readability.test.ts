import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8');

/**
 * La letra chica costaba leerla en el celular. La base pasa a 18px y los
 * textos de pantalla no bajan de 0.72rem (~13px). La impresión térmica
 * (mm/pt) no se toca.
 */
describe('legibilidad de las fuentes', () => {
  it('usa una base de 18px', () => {
    expect(css).toMatch(/html\s*\{[^}]*font-size:\s*112\.5%;/s);
  });

  it('no deja textos de pantalla por debajo de 0.72rem', () => {
    const sizes = [...css.matchAll(/font-size:\s*([0-9.]+)rem/g)].map((match) => Number(match[1]));
    expect(sizes.length).toBeGreaterThan(100);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.72);
  });

  it('agranda los campos del formulario y destaca el vuelto', () => {
    expect(css).toMatch(/button,\s*input,\s*select,\s*textarea\s*\{[^}]*font-size:\s*1rem;/s);
    expect(css).toMatch(/\.bill-fields label\s*\{[^}]*font-size:\s*0\.9rem;/s);
    expect(css).toMatch(/\.bill-hint\s*\{[^}]*font-size:\s*0\.95rem;/s);
    expect(css).toMatch(/\.bill-hint\.is-change\s*\{[^}]*font-size:\s*1\.05rem;/s);
  });

  it('mantiene el comprobante impreso en unidades fijas (pt/mm)', () => {
    expect(css).toMatch(
      /\.receipt-print-area \.receipt\s*\{[^}]*font-size:\s*8\.5pt\s*!important;/s,
    );
    expect(css).toMatch(/\.receipt-print-area \.receipt-total\s*\{[^}]*font-size:\s*10pt;/s);
  });
});
