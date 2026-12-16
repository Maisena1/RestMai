import type { FastifyInstance } from 'fastify';
import type { PrintResult } from '@restmai/shared';
import type { AppDatabase } from '../db/client';
import { requirePermission } from '../auth/guards';
import { HttpError } from '../lib/errors';
import { parseIdParam } from '../lib/validation';
import { getBill } from '../repositories/billing.repo';
import { getLocationSettings } from '../repositories/kitchen.repo';
import { buildReceiptEscPos, buildTestTicketEscPos } from '../printing/escpos';
import { PrinterError, type PrinterDriver } from '../printing/driver';

export function printingRoutes(db: AppDatabase, driver: PrinterDriver) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    const canConfigure = requirePermission('catalog:write');
    const canPrint = requirePermission('payments:write');

    async function send(printerName: string, data: Buffer): Promise<void> {
      try {
        await driver.printRaw(printerName, data);
      } catch (error) {
        const detail = error instanceof PrinterError ? error.message : 'error inesperado';
        throw new HttpError(
          502,
          'PRINT_FAILED',
          `No se pudo imprimir en "${printerName}": ${detail}`,
        );
      }
    }

    /** Impresoras instaladas en la PC donde corre la API (Configuración). */
    app.get('/printers', { preHandler: canConfigure }, async () => {
      try {
        return await driver.listPrinters();
      } catch (error) {
        const detail = error instanceof PrinterError ? error.message : 'error inesperado';
        throw new HttpError(
          502,
          'PRINTER_LIST_FAILED',
          `No se pudieron detectar las impresoras: ${detail}`,
        );
      }
    });

    /** Ticket de prueba con el nombre del local y caracteres acentuados. */
    app.post('/printers/test', { preHandler: canConfigure }, async (request) => {
      const settings = getLocationSettings(db, request.user.tenantId, request.user.locationId);
      if (!settings.printerName) {
        throw new HttpError(
          409,
          'PRINTER_NOT_CONFIGURED',
          'Primero elegí una impresora en Configuración → Impresora.',
        );
      }
      await send(settings.printerName, buildTestTicketEscPos(settings.locationName));
      const result: PrintResult = { ok: true, printerName: settings.printerName };
      return result;
    });

    /** Imprime el comprobante no fiscal de una mesa con pagos registrados. */
    app.post('/orders/:id/print', { preHandler: canPrint }, async (request) => {
      const id = parseIdParam(request.params);
      const bill = getBill(db, request.user.tenantId, id);
      if (bill.paidCents <= 0) {
        throw new HttpError(
          409,
          'ORDER_NOT_PAID',
          'La mesa todavía no tiene pagos registrados para imprimir el comprobante.',
        );
      }
      const settings = getLocationSettings(db, request.user.tenantId, request.user.locationId);
      if (!settings.printerName) {
        throw new HttpError(
          409,
          'PRINTER_NOT_CONFIGURED',
          'No hay una impresora configurada. Elegila en Configuración → Impresora.',
        );
      }
      await send(settings.printerName, buildReceiptEscPos(bill));
      const result: PrintResult = { ok: true, printerName: settings.printerName };
      return result;
    });
  };
}
