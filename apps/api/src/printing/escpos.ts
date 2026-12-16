import {
  PAYMENT_METHOD_LABELS,
  RECEIPT_WIDTH_CHARS,
  formatCents,
  type BillSummary,
} from '@restmai/shared';

/**
 * Armado del comprobante NO fiscal en comandos ESC/POS (térmica de 58 mm).
 *
 * - Ancho estándar: 32 caracteres (fuente A).
 * - Codepage PC850 para acentos y ñ (`ESC t 2`), con respaldo ASCII.
 * - Nombre del local y total en doble altura; línea de corte al final.
 */

const ESC = 0x1b;
const GS = 0x1d;

/** Bytes PC850 de los caracteres españoles más usados en los comprobantes. */
const CP850_BYTES: Record<string, number> = {
  á: 0xa0,
  é: 0x82,
  í: 0xa1,
  ó: 0xa2,
  ú: 0xa3,
  ñ: 0xa4,
  Ñ: 0xa5,
  '¿': 0xa8,
  '¡': 0xad,
  ü: 0x81,
  Ü: 0x9a,
  Á: 0xb5,
  É: 0x90,
  Í: 0xd6,
  Ó: 0xe0,
  Ú: 0xe9,
  º: 0xa7,
  ª: 0xa6,
};

const ASCII_REPLACEMENTS: Record<string, string> = {
  '\u00a0': ' ',
  '×': 'x',
  '·': '-',
  '–': '-',
  '—': '-',
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '…': '...',
};

/** Codifica texto a bytes PC850; lo que no existe se pasa a ASCII o `?`. */
export function encodeCp850(text: string): Buffer {
  const bytes: number[] = [];
  for (const char of text) {
    if (char === '\n') {
      bytes.push(0x0a);
      continue;
    }
    const code = char.codePointAt(0) ?? 0x3f;
    if (code < 0x80) {
      bytes.push(code);
      continue;
    }
    const mapped = CP850_BYTES[char];
    if (mapped !== undefined) {
      bytes.push(mapped);
      continue;
    }
    const replacement = ASCII_REPLACEMENTS[char];
    if (replacement !== undefined) {
      bytes.push(...encodeCp850(replacement));
      continue;
    }
    const folded = char.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/^[\x20-\x7e]+$/.test(folded)) {
      bytes.push(...encodeCp850(folded));
    } else {
      bytes.push(0x3f);
    }
  }
  return Buffer.from(bytes);
}

/** Corta un texto en líneas de hasta `width` caracteres sin partir palabras. */
export function wrapText(text: string, width: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    let chunk = word;
    while (chunk.length > width) {
      if (current) {
        lines.push(current);
        current = '';
      }
      lines.push(chunk.slice(0, width));
      chunk = chunk.slice(width);
    }
    if (!current) {
      current = chunk;
    } else if (current.length + 1 + chunk.length <= width) {
      current = `${current} ${chunk}`;
    } else {
      lines.push(current);
      current = chunk;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Ubica `left` a la izquierda y `right` a la derecha; si no entra, baja el importe. */
function twoColumns(left: string, right: string, width: number): string[] {
  const gap = width - left.length - right.length;
  if (gap >= 1) return [`${left}${' '.repeat(gap)}${right}`];

  const wrapped = wrapText(left, width);
  const lastIndex = wrapped.length - 1;
  const last = wrapped[lastIndex] ?? '';
  const lastGap = width - last.length - right.length;
  if (lastGap >= 1) {
    wrapped[lastIndex] = `${last}${' '.repeat(lastGap)}${right}`;
    return wrapped;
  }
  return [...wrapped, `${' '.repeat(Math.max(0, width - right.length))}${right}`];
}

function formatDateTimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

class EscPosBuilder {
  private readonly chunks: Buffer[] = [];

  constructor(readonly width: number) {}

  raw(...bytes: number[]): this {
    this.chunks.push(Buffer.from(bytes));
    return this;
  }

  line(text = ''): this {
    this.chunks.push(encodeCp850(text), Buffer.from([0x0a]));
    return this;
  }

  lines(rows: readonly string[]): this {
    for (const row of rows) this.line(row);
    return this;
  }

  rule(): this {
    return this.line('-'.repeat(this.width));
  }

  centeredLines(text: string): this {
    return this.lines(wrapText(text, this.width));
  }

  columns(left: string, right: string): this {
    return this.lines(twoColumns(left, right, this.width));
  }

  build(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

function startDocument(out: EscPosBuilder): void {
  out
    .raw(ESC, 0x40) // ESC @: inicializar
    .raw(ESC, 0x74, 0x02) // ESC t 2: página de códigos PC850
    .raw(ESC, 0x61, 0x01); // ESC a 1: centrar
}

function endDocument(out: EscPosBuilder): void {
  out
    .line()
    .raw(ESC, 0x64, 0x04) // ESC d 4: avanzar 4 líneas
    .raw(GS, 0x56, 0x42, 0x00); // GS V 66 0: corte parcial con avance
}

function bold(out: EscPosBuilder, on: boolean): void {
  out.raw(ESC, 0x45, on ? 0x01 : 0x00);
}

/** Doble altura sin cambiar el ancho (mantiene las 32 columnas). */
function doubleHeight(out: EscPosBuilder, on: boolean): void {
  out.raw(GS, 0x21, on ? 0x01 : 0x00);
}

export interface ReceiptBuildOptions {
  width?: number;
}

/** Comprobante no fiscal de una mesa (cobro y reimpresión). */
export function buildReceiptEscPos(bill: BillSummary, options: ReceiptBuildOptions = {}): Buffer {
  const width = options.width ?? RECEIPT_WIDTH_CHARS;
  const out = new EscPosBuilder(width);

  startDocument(out);
  bold(out, true);
  doubleHeight(out, true);
  out.centeredLines(bill.locationName);
  doubleHeight(out, false);
  out.centeredLines('COMPROBANTE NO FISCAL');
  bold(out, false);
  out.centeredLines('No válido como factura');
  out.line();

  out.raw(ESC, 0x61, 0x00); // izquierda
  out.lines(wrapText(`Mesa: ${bill.tableName}`, width));
  out.line(`Fecha: ${formatDateTimeLocal(bill.openedAt)}`);
  out.line(`Personas: ${bill.guestCount}`);
  out.rule();

  for (const line of bill.lines) {
    out.columns(`${line.quantity}x ${line.productName}`, formatCents(line.totalCents));
    for (const modifier of line.modifiers) {
      out.lines(wrapText(`  + ${modifier}`, width));
    }
  }

  out.rule();
  bold(out, true);
  doubleHeight(out, true);
  out.columns('TOTAL', formatCents(bill.totalCents));
  doubleHeight(out, false);
  bold(out, false);

  if (bill.payments.length > 0) {
    out.line();
    for (const payment of bill.payments) {
      out.columns(PAYMENT_METHOD_LABELS[payment.method], formatCents(payment.amountCents));
    }
    if (bill.tipCents > 0) {
      out.columns('Propina', formatCents(bill.tipCents));
    }
  }

  out.line().raw(ESC, 0x61, 0x01);
  out.centeredLines('Documento no fiscal - No válido como factura');
  out.centeredLines('¡Gracias por su visita!');
  endDocument(out);

  return out.build();
}

/** Ticket de prueba para verificar la impresora desde Configuración. */
export function buildTestTicketEscPos(
  locationName: string,
  options: ReceiptBuildOptions = {},
): Buffer {
  const width = options.width ?? RECEIPT_WIDTH_CHARS;
  const out = new EscPosBuilder(width);

  startDocument(out);
  bold(out, true);
  doubleHeight(out, true);
  out.centeredLines(locationName);
  doubleHeight(out, false);
  out.centeredLines('PRUEBA DE IMPRESIÓN');
  bold(out, false);
  out.centeredLines('Comprobante NO fiscal');
  out.line();
  out.centeredLines('Si podés leer esto, la impresora funciona.');
  out.centeredLines('Ñandú á é í ó ú ¡Hola!');
  endDocument(out);

  return out.build();
}
