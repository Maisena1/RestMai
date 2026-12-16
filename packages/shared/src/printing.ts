/**
 * Impresión de comprobantes no fiscales en impresora térmica ESC/POS (58 mm).
 * La configuración vive en el local; el agente de impresión corre en la misma
 * PC que la API y manda los bytes crudos al spooler de Windows.
 */

/** Impresora instalada en la PC donde corre la API. */
export interface PrinterInfo {
  name: string;
  isDefault: boolean;
}

/** Resultado de mandar un comprobante a la impresora. */
export interface PrintResult {
  ok: true;
  printerName: string;
}

/** Ancho de un ticket de 58 mm en caracteres (fuente A estándar). */
export const RECEIPT_WIDTH_CHARS = 32;

/** Modelo recomendado (Nictom IT02 y similares). Solo informativo para la UI. */
export const RECEIPT_PRINTER_LABEL = 'Térmica 58 mm (ESC/POS)';
