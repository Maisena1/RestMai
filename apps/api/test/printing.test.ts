import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  RECEIPT_WIDTH_CHARS,
  formatCents,
  type BillSummary,
  type PrinterInfo,
} from '@restmai/shared';
import { productId, tableId } from '../src/db/seed-data';
import { buildReceiptEscPos, encodeCp850, wrapText } from '../src/printing/escpos';
import { PrinterError, type PrinterDriver } from '../src/printing/driver';
import {
  bearer,
  createTestContext,
  loginAs,
  KITCHEN,
  OWNER,
  WAITER,
  type TestContext,
} from './helpers';

class FakePrinterDriver implements PrinterDriver {
  printers: PrinterInfo[] = [
    { name: 'Nictom IT02', isDefault: true },
    { name: 'Microsoft Print to PDF', isDefault: false },
  ];
  printed: Array<{ printerName: string; data: Buffer }> = [];
  failPrint: Error | null = null;
  failList: Error | null = null;

  async listPrinters(): Promise<PrinterInfo[]> {
    if (this.failList) throw this.failList;
    return this.printers;
  }

  async printRaw(printerName: string, data: Buffer): Promise<void> {
    if (this.failPrint) throw this.failPrint;
    this.printed.push({ printerName, data });
  }
}

function receiptLines(buffer: Buffer): string[] {
  const lines: string[] = [];
  let current: number[] = [];
  for (let index = 0; index < buffer.length; index += 1) {
    const byte = buffer[index]!;
    if (byte === 0x0a) {
      lines.push(Buffer.from(current).toString('latin1'));
      current = [];
      continue;
    }
    if (byte === 0x1b || byte === 0x1d) {
      const command = buffer[index + 1];
      index += 1;
      if (byte === 0x1b) {
        if (command !== 0x40) index += 1; // ESC @ no lleva parámetro
      } else if (command === 0x56) {
        index += 2; // GS V m n
      } else {
        index += 1; // GS ! n
      }
      continue;
    }
    if (byte >= 0x20) current.push(byte);
  }
  return lines;
}

/** `formatCents` usa espacio duro; en el ticket se imprime espacio común. */
function money(cents: number): string {
  return formatCents(cents).replace(/\u00a0/g, ' ');
}

const sampleBill: BillSummary = {
  orderId: '11111111-1111-4111-8111-111111111111',
  locationName: 'Café Ñandú',
  tableName: 'Mesa 4',
  guestCount: 2,
  openedAt: '2026-12-16T18:30:00.000Z',
  orderStatus: 'closed',
  subtotalCents: 1500000,
  totalCents: 1500000,
  paidCents: 1500000,
  tipCents: 100000,
  dueCents: 0,
  lines: [
    {
      id: 'line-1',
      productName: 'Milanesa napolitana con papas fritas y ensalada mixta',
      quantity: 1,
      unitPriceCents: 1200000,
      totalCents: 1200000,
      status: 'delivered',
      modifiers: ['Sin cebolla', 'Punto de cocción: jugoso'],
    },
    {
      id: 'line-2',
      productName: 'Empanadas de carne (3 unidades)',
      quantity: 2,
      unitPriceCents: 150000,
      totalCents: 300000,
      status: 'delivered',
      modifiers: [],
    },
  ],
  payments: [
    {
      id: 'pay-1',
      orderId: '11111111-1111-4111-8111-111111111111',
      method: 'cash',
      amountCents: 1000000,
      tipCents: 100000,
      reference: null,
      paidAt: '2026-12-16T19:00:00.000Z',
      createdByName: 'Lucía',
    },
    {
      id: 'pay-2',
      orderId: '11111111-1111-4111-8111-111111111111',
      method: 'transfer',
      amountCents: 500000,
      tipCents: 0,
      reference: null,
      paidAt: '2026-12-16T19:01:00.000Z',
      createdByName: 'Lucía',
    },
  ],
};

describe('comprobante ESC/POS (58 mm)', () => {
  it('arma el comprobante no fiscal con local, ítems, total, pagos y propina', () => {
    const buffer = buildReceiptEscPos(sampleBill);
    const text = buffer.toString('latin1');

    expect(text).toContain('COMPROBANTE NO FISCAL');
    expect(text).toContain('Documento no fiscal - No v');
    expect(text).toContain('Mesa: Mesa 4');
    expect(text).toContain('TOTAL');
    expect(text).toContain(money(sampleBill.totalCents));
    expect(text).toContain('Empanadas de carne');
    expect(text).toContain('Efectivo');
    expect(text).toContain('Transferencia');
    expect(text).toContain('Propina');
    expect(text).toContain('Sin cebolla');
    // Inicializa (ESC @), elige PC850 (ESC t 2) y termina con corte GS V 66 0.
    expect(buffer.subarray(0, 2)).toEqual(Buffer.from([0x1b, 0x40]));
    expect(buffer.includes(Buffer.from([0x1b, 0x74, 0x02]))).toBe(true);
    expect(buffer.subarray(-4)).toEqual(Buffer.from([0x1d, 0x56, 0x42, 0x00]));
  });

  it('codifica acentos, ñ y signos de apertura en PC850', () => {
    expect(encodeCp850('Ñandú áéíóú ¡Hola!')).toEqual(
      Buffer.from([
        0xa5, 0x61, 0x6e, 0x64, 0xa3, 0x20, 0xa0, 0x82, 0xa1, 0xa2, 0xa3, 0x20, 0xad, 0x48, 0x6f,
        0x6c, 0x61, 0x21,
      ]),
    );
    const buffer = buildReceiptEscPos(sampleBill);
    expect(buffer.includes(Buffer.from([0xa5]))).toBe(true); // Ñ de "Café Ñandú"
  });

  it('respeta las 32 columnas y baja el importe cuando el nombre es largo', () => {
    const lines = receiptLines(buildReceiptEscPos(sampleBill));
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(RECEIPT_WIDTH_CHARS);
    }
    // El total del ítem largo quedó en su propia línea alineada a la derecha.
    const totalLine = lines.find((line) => line.trim() === money(1200000));
    expect(totalLine).toBeDefined();
    expect(totalLine!.startsWith(' ')).toBe(true);

    expect(
      wrapText('uno dos tres cuatro cinco seis siete ocho nueve', 20).every((l) => l.length <= 20),
    ).toBe(true);
  });
});

describe('rutas de impresión', () => {
  let context: TestContext;
  let driver: FakePrinterDriver;
  let ownerToken: string;
  let waiterToken: string;
  let kitchenToken: string;
  let orderId: string;
  let totalCents: number;

  beforeAll(async () => {
    driver = new FakePrinterDriver();
    context = createTestContext(undefined, { printerDriver: driver });
    ownerToken = await loginAs(context.app, OWNER);
    waiterToken = await loginAs(context.app, WAITER);
    kitchenToken = await loginAs(context.app, KITCHEN);

    const open = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(5), guestCount: 2 },
    });
    expect(open.statusCode).toBe(201);
    orderId = (open.json() as { id: string }).id;

    const add = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: bearer(waiterToken),
      payload: { productId: productId(0), quantity: 2 },
    });
    expect(add.statusCode).toBe(200);

    const bill = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(waiterToken),
    });
    expect(bill.statusCode).toBe(200);
    totalCents = (bill.json() as BillSummary).totalCents;

    const cash = await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(waiterToken),
      payload: { openingCents: 500000 },
    });
    expect(cash.statusCode).toBe(201);
  });

  afterAll(async () => {
    await context.close();
  });

  it('arranca sin impresora configurada y pide configurarla para probar', async () => {
    const settings = await context.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: bearer(ownerToken),
    });
    expect(settings.json()).toMatchObject({ printerName: null, autoPrint: false });

    const test = await context.app.inject({
      method: 'POST',
      url: '/api/printers/test',
      headers: bearer(ownerToken),
    });
    expect(test.statusCode).toBe(409);
    expect(test.json()).toMatchObject({ error: { code: 'PRINTER_NOT_CONFIGURED' } });
  });

  it('solo quien configura el local puede cambiar la impresora', async () => {
    const denied = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(waiterToken),
      payload: { printerName: 'Nictom IT02' },
    });
    expect(denied.statusCode).toBe(403);

    const update = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(ownerToken),
      payload: { printerName: 'Nictom IT02', autoPrint: true },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ printerName: 'Nictom IT02', autoPrint: true });

    const saved = await context.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: bearer(waiterToken),
    });
    expect(saved.json()).toMatchObject({ printerName: 'Nictom IT02', autoPrint: true });
  });

  it('lista las impresoras instaladas solo para quien configura', async () => {
    const list = await context.app.inject({
      method: 'GET',
      url: '/api/printers',
      headers: bearer(ownerToken),
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual([
      { name: 'Nictom IT02', isDefault: true },
      { name: 'Microsoft Print to PDF', isDefault: false },
    ]);

    const denied = await context.app.inject({
      method: 'GET',
      url: '/api/printers',
      headers: bearer(waiterToken),
    });
    expect(denied.statusCode).toBe(403);

    driver.failList = new PrinterError('no se pudo ejecutar Windows PowerShell');
    const failed = await context.app.inject({
      method: 'GET',
      url: '/api/printers',
      headers: bearer(ownerToken),
    });
    driver.failList = null;
    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({ error: { code: 'PRINTER_LIST_FAILED' } });
  });

  it('manda un ticket de prueba a la impresora configurada', async () => {
    const before = driver.printed.length;
    const test = await context.app.inject({
      method: 'POST',
      url: '/api/printers/test',
      headers: bearer(ownerToken),
    });
    expect(test.statusCode).toBe(200);
    expect(test.json()).toEqual({ ok: true, printerName: 'Nictom IT02' });
    expect(driver.printed).toHaveLength(before + 1);
    const job = driver.printed.at(-1)!;
    expect(job.printerName).toBe('Nictom IT02');
    expect(job.data.includes(Buffer.from('PRUEBA DE IMPRESI'))).toBe(true);
    expect(job.data.subarray(-4)).toEqual(Buffer.from([0x1d, 0x56, 0x42, 0x00]));
  });

  it('no imprime una mesa sin pagos registrados', async () => {
    const before = driver.printed.length;
    const response = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/print`,
      headers: bearer(waiterToken),
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'ORDER_NOT_PAID' } });
    expect(driver.printed).toHaveLength(before);
  });

  it('el mozo cobra e imprime el comprobante no fiscal', async () => {
    const payment = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: bearer(waiterToken),
      payload: { method: 'cash', amountCents: totalCents },
    });
    expect(payment.statusCode).toBe(200);
    expect(payment.json()).toMatchObject({ closed: true });

    const before = driver.printed.length;
    const print = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/print`,
      headers: bearer(waiterToken),
    });
    expect(print.statusCode).toBe(200);
    expect(print.json()).toEqual({ ok: true, printerName: 'Nictom IT02' });
    expect(driver.printed).toHaveLength(before + 1);

    const job = driver.printed.at(-1)!;
    const text = job.data.toString('latin1');
    expect(job.printerName).toBe('Nictom IT02');
    expect(text).toContain('COMPROBANTE NO FISCAL');
    expect(text).toContain('Documento no fiscal');
    expect(text).toContain('Mesa 6');
    expect(text).toContain(money(totalCents));
  });

  it('avisa si la impresora falla sin perder el cobro', async () => {
    driver.failPrint = new PrinterError('el servicio de impresión de Windows no responde');
    const failed = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/print`,
      headers: bearer(waiterToken),
    });
    driver.failPrint = null;
    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({ error: { code: 'PRINT_FAILED' } });
    expect((failed.json() as { error: { message: string } }).error.message).toContain(
      'Nictom IT02',
    );

    const bill = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(waiterToken),
    });
    expect(bill.json()).toMatchObject({ paidCents: totalCents, dueCents: 0 });
  });

  it('rechaza la impresión a roles sin permiso de cobro', async () => {
    const denied = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/print`,
      headers: bearer(kitchenToken),
    });
    expect(denied.statusCode).toBe(403);
  });

  it('pide configurar una impresora antes de imprimir', async () => {
    const clear = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(ownerToken),
      payload: { printerName: null },
    });
    expect(clear.statusCode).toBe(200);
    expect(clear.json()).toMatchObject({ printerName: null });

    const print = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/print`,
      headers: bearer(waiterToken),
    });
    expect(print.statusCode).toBe(409);
    expect(print.json()).toMatchObject({ error: { code: 'PRINTER_NOT_CONFIGURED' } });
  });
});
