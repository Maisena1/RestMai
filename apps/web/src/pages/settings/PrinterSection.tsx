import { useCallback, useEffect, useState } from 'react';
import type { PrinterInfo } from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { useLocationSettings } from '../../location/useLocationSettings';
import { AlertIcon, CheckIcon } from '../../components/icons';

type Notice = { kind: 'success' | 'error'; text: string };

/** Configuración de la impresora térmica de comprobantes no fiscales. */
export function PrinterSection() {
  const { settings, refresh } = useLocationSettings();
  const [printers, setPrinters] = useState<PrinterInfo[] | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const loadPrinters = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      setPrinters(await api.printers.list());
    } catch (error) {
      setPrinters(null);
      setListError(
        error instanceof ApiError ? error.message : 'No pudimos detectar las impresoras.',
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadPrinters();
  }, [loadPrinters]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const savedName = settings?.printerName ?? '';
  const detectedNames = printers?.map((printer) => printer.name) ?? [];
  const optionNames =
    savedName && !detectedNames.includes(savedName) ? [savedName, ...detectedNames] : detectedNames;

  async function savePrinterName(value: string) {
    setSavingName(true);
    try {
      // Al elegir una impresora, la impresión automática al cobrar queda activada.
      await api.settings.update(
        value ? { printerName: value, autoPrint: true } : { printerName: null },
      );
      await refresh();
      setNotice({
        kind: 'success',
        text: value
          ? `Impresora guardada: ${value}. El comprobante se imprime solo al cobrar.`
          : 'Se desactivó la impresión.',
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos guardar la impresora.',
      });
    } finally {
      setSavingName(false);
    }
  }

  async function saveAutoPrint(value: boolean) {
    setSavingAuto(true);
    try {
      await api.settings.update({ autoPrint: value });
      await refresh();
      setNotice({
        kind: 'success',
        text: value
          ? 'El comprobante se imprime solo al cobrar la mesa.'
          : 'El comprobante se imprime solo cuando lo pedís.',
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos guardar la opción.',
      });
    } finally {
      setSavingAuto(false);
    }
  }

  async function testPrint() {
    setTesting(true);
    try {
      const result = await api.printers.test();
      setNotice({
        kind: 'success',
        text: `Ticket de prueba enviado a "${result.printerName}". Revisá la impresora.`,
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos imprimir la prueba.',
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <section className="panel settings-panel">
      <div className="section-head">
        <h2>Impresora</h2>
      </div>
      <p className="muted">
        Comprobante no fiscal en térmica de 58 mm (ESC/POS, por ejemplo Nictom IT02). La impresora
        tiene que estar instalada en la compu donde corre la API.
      </p>

      {listError && (
        <div className="alert alert-error">
          <AlertIcon size={17} /> <span>{listError}</span>
        </div>
      )}

      <div className="printer-fields">
        <label>
          <span>Impresora instalada</span>
          <select
            value={savedName}
            onChange={(event) => void savePrinterName(event.target.value)}
            disabled={savingName}
          >
            <option value="">Sin impresora</option>
            {optionNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="button-small"
          onClick={() => void loadPrinters()}
          disabled={loadingList}
        >
          {loadingList ? 'Buscando…' : 'Actualizar lista'}
        </button>
      </div>

      <label className="printer-check">
        <input
          type="checkbox"
          checked={Boolean(settings?.autoPrint)}
          disabled={!savedName || savingAuto}
          onChange={(event) => void saveAutoPrint(event.target.checked)}
        />
        <span>Imprimir automáticamente al cobrar la mesa</span>
      </label>

      <p className="printer-hint">
        Si la impresora está configurada, al saldar la cuenta el comprobante sale solo. El botón PDF
        del comprobante queda como respaldo.
      </p>

      <div className="printer-actions">
        <button
          type="button"
          className="button-secondary"
          onClick={() => void testPrint()}
          disabled={!savedName || testing}
        >
          {testing ? 'Enviando…' : 'Imprimir prueba'}
        </button>
      </div>

      {notice && (
        <div
          className={`alert ${notice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
          role="status"
        >
          {notice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
          <span>{notice.text}</span>
        </div>
      )}
    </section>
  );
}
