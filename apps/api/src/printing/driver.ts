import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PrinterInfo } from '@restmai/shared';

/**
 * Envío de bytes crudos ESC/POS a una cola de impresión de Windows.
 *
 * Usa el spooler con tipo de dato RAW: el driver de la impresora no toca los
 * bytes, así que sirve cualquier térmica ESC/POS (por ejemplo Nictom IT02
 * instalada con el driver genérico). No requiere dependencias nativas de Node.
 */

export class PrinterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrinterError';
  }
}

export interface PrinterDriver {
  listPrinters(): Promise<PrinterInfo[]>;
  printRaw(printerName: string, data: Buffer): Promise<void>;
}

const LIST_TIMEOUT_MS = 15_000;
const PRINT_TIMEOUT_MS = 25_000;

function quotePs(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const LIST_SCRIPT = `
$ErrorActionPreference = 'Stop'
$items = @(Get-CimInstance Win32_Printer | Where-Object { $_.Name } | ForEach-Object {
  [pscustomobject]@{ name = [string]$_.Name; isDefault = [bool]$_.Default }
})
ConvertTo-Json -InputObject $items -Compress
`;

function printScript(printerName: string, filePath: string): string {
  return `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RestMaiRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DOC_INFO_1 { public string pDocName; public string pOutputFile; public string pDatatype; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool OpenPrinter(string name, out IntPtr h, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern int StartDocPrinter(IntPtr h, int level, ref DOC_INFO_1 info);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr h, byte[] data, int count, out int written);
  public static void Send(string printer, byte[] data) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("OpenPrinter " + Marshal.GetLastWin32Error());
    try {
      var info = new DOC_INFO_1 { pDocName = "RestMai", pDatatype = "RAW", pOutputFile = null };
      if (StartDocPrinter(h, 1, ref info) == 0) throw new Exception("StartDocPrinter " + Marshal.GetLastWin32Error());
      try {
        if (!StartPagePrinter(h)) throw new Exception("StartPagePrinter " + Marshal.GetLastWin32Error());
        int offset = 0;
        int written;
        while (offset < data.Length) {
          int chunk = Math.Min(4096, data.Length - offset);
          byte[] part = new byte[chunk];
          Array.Copy(data, offset, part, 0, chunk);
          if (!WritePrinter(h, part, chunk, out written)) throw new Exception("WritePrinter " + Marshal.GetLastWin32Error());
          offset += written;
        }
        EndPagePrinter(h);
      } finally {
        EndDocPrinter(h);
      }
    } finally {
      ClosePrinter(h);
    }
  }
}
"@
$bytes = [System.IO.File]::ReadAllBytes(${quotePs(filePath)})
[RestMaiRawPrinter]::Send(${quotePs(printerName)}, $bytes)
`;
}

function friendlyDetail(detail: string): string {
  const text = detail.trim();
  if (/OpenPrinter/i.test(text)) {
    if (/1722/.test(text)) return 'el servicio de impresión de Windows no responde';
    if (/\b5\b/.test(text)) return 'Windows no permitió usar la impresora';
    return 'no se encontró la impresora en Windows';
  }
  if (/StartDocPrinter|StartPagePrinter|WritePrinter/i.test(text)) {
    return 'Windows no pudo enviar el trabajo a la impresora (revisá que esté encendida y con papel)';
  }
  if (/no se puede encontrar|not found|0x80070490/i.test(text)) {
    return 'no se encontró la impresora en Windows';
  }
  const compact = text.split(/\r?\n/).filter(Boolean).pop() ?? text;
  return compact.length > 180 ? `${compact.slice(0, 177)}...` : compact;
}

function runPowerShell(script: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true },
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (error: Error | null, output = ''): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(output);
    };

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // El proceso ya terminó.
      }
      finish(new PrinterError('la impresora tardó demasiado en responder'));
    }, timeoutMs);

    child.stdout.on('data', (data: Buffer) => {
      stdout += data.toString();
    });
    child.stderr.on('data', (data: Buffer) => {
      stderr += data.toString();
    });
    child.on('error', (error) => {
      finish(new PrinterError(`no se pudo ejecutar Windows PowerShell: ${error.message}`));
    });
    child.on('close', (code) => {
      if (code === 0) finish(null, stdout.trim());
      else finish(new PrinterError(friendlyDetail(stderr || stdout || `código ${code ?? '?'}`)));
    });
  });
}

function parsePrinterList(raw: string): PrinterInfo[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    const items = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
    const printers: PrinterInfo[] = [];
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      const candidate = item as { name?: unknown; isDefault?: unknown };
      if (typeof candidate.name !== 'string' || !candidate.name) continue;
      printers.push({ name: candidate.name, isDefault: Boolean(candidate.isDefault) });
    }
    return printers.sort((a, b) => a.name.localeCompare(b.name, 'es'));
  } catch {
    return [];
  }
}

/** Driver real: spooler de Windows por PowerShell (solo Windows). */
export function createSystemPrinterDriver(): PrinterDriver {
  let queue: Promise<void> = Promise.resolve();

  async function printNow(printerName: string, data: Buffer): Promise<void> {
    if (process.platform !== 'win32') {
      throw new PrinterError('la impresión directa solo está disponible en Windows');
    }
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'restmai-print-'));
    const filePath = path.join(tempDir, 'job.bin');
    try {
      fs.writeFileSync(filePath, data);
      await runPowerShell(printScript(printerName, filePath), PRINT_TIMEOUT_MS);
    } finally {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Limpieza best-effort del temporal.
      }
    }
  }

  return {
    async listPrinters(): Promise<PrinterInfo[]> {
      if (process.platform !== 'win32') return [];
      try {
        const output = await runPowerShell(LIST_SCRIPT, LIST_TIMEOUT_MS);
        return parsePrinterList(output);
      } catch (error) {
        throw new PrinterError(
          error instanceof PrinterError
            ? error.message
            : 'no se pudieron detectar las impresoras de Windows',
        );
      }
    },

    printRaw(printerName: string, data: Buffer): Promise<void> {
      const run = queue.then(() => printNow(printerName, data));
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
