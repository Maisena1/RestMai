import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatCents,
  pesosToCents,
  splitEvenly,
  tipFromPercent,
  type BillSummary,
  type Order,
  type PaymentMethod,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { formatTime } from '../../lib/format';
import { useLocationSettings } from '../../location/useLocationSettings';
import { Receipt } from '../../components/Receipt';
import { AlertIcon, CheckIcon, TrashIcon } from '../../components/icons';

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  qr: 'QR',
  other: 'Otro',
};

const METHODS: PaymentMethod[] = ['cash', 'card', 'transfer', 'qr', 'other'];
const TIP_PERCENTS = [0, 10, 15, 20];

function toPesos(cents: number): string {
  return (cents / 100).toFixed(2);
}

function parsePesos(value: string): number | null {
  if (!value.trim()) return null;
  try {
    return pesosToCents(value);
  } catch {
    return null;
  }
}

interface BillPanelProps {
  order: Order;
  canCollect: boolean;
  onClose: () => void;
  onChanged: () => void;
  /** Modo Lite: monto total + medio de pago, sin división ni propina. */
  lite?: boolean;
}

export function BillPanel({ order, canCollect, onClose, onChanged, lite = false }: BillPanelProps) {
  const { settings } = useLocationSettings();
  const printerName = settings?.printerName ?? null;
  const [bill, setBill] = useState<BillSummary | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [amount, setAmount] = useState('');
  const [tendered, setTendered] = useState('');
  const [tip, setTip] = useState('');
  const [reference, setReference] = useState('');
  const [parts, setParts] = useState(2);
  const [selectedLines, setSelectedLines] = useState<string[]>([]);
  const [showReceipt, setShowReceipt] = useState(false);
  const [printState, setPrintState] = useState<'idle' | 'printing' | 'ok' | 'error'>('idle');
  const [printError, setPrintError] = useState('');
  const [cashClosed, setCashClosed] = useState(false);
  const [openingAmount, setOpeningAmount] = useState('');

  const loadBill = useCallback(async () => {
    try {
      const data = await api.orders.bill(order.id);
      setBill(data);
      setStatus('ready');
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'No pudimos cargar la cuenta.');
      setStatus('error');
    }
  }, [order.id]);

  useEffect(() => {
    void loadBill();
  }, [loadBill]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const dueCents = bill?.dueCents ?? 0;
  const amountCents = parsePesos(amount);
  // En efectivo se pregunta con cuánto paga; vacío = pago justo.
  const tenderedCents = parsePesos(tendered);
  const change = useMemo(() => {
    if (method !== 'cash') return null;
    if (tenderedCents === null || amountCents === null) return null;
    if (tenderedCents < amountCents) return null;
    return tenderedCents - amountCents;
  }, [method, tenderedCents, amountCents]);
  const cashShort =
    method === 'cash' &&
    tenderedCents !== null &&
    amountCents !== null &&
    tenderedCents < amountCents;
  const tipCents = parsePesos(tip) ?? 0;
  const methods = lite
    ? METHODS.filter((value) => value === 'cash' || value === 'card' || value === 'transfer')
    : METHODS;

  // En Lite el monto viene listo con el total de la mesa.
  useEffect(() => {
    if (!lite || !bill || bill.orderStatus !== 'open' || amount !== '') return;
    setAmount(toPesos(bill.dueCents));
  }, [lite, bill, amount]);

  const equalParts = useMemo(() => splitEvenly(dueCents, parts), [dueCents, parts]);
  const selectedTotalCents = useMemo(() => {
    if (!bill) return 0;
    return bill.lines
      .filter((line) => selectedLines.includes(line.id))
      .reduce((total, line) => total + line.totalCents, 0);
  }, [bill, selectedLines]);

  const canSubmit =
    canCollect &&
    bill !== null &&
    bill.orderStatus === 'open' &&
    amountCents !== null &&
    amountCents > 0 &&
    amountCents <= dueCents &&
    !cashShort &&
    (method !== 'cash' || tenderedCents === null || tenderedCents >= amountCents) &&
    !busy;

  function toggleLine(id: string) {
    setSelectedLines((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }

  const printReceipt = useCallback(async () => {
    setPrintState('printing');
    setPrintError('');
    try {
      await api.orders.print(order.id);
      setPrintState('ok');
    } catch (error) {
      setPrintError(
        error instanceof ApiError ? error.message : 'No pudimos imprimir el comprobante.',
      );
      setPrintState('error');
    }
  }, [order.id]);

  async function registerPayment(value: number) {
    setBusy(true);
    setErrorMessage('');
    setPrintState('idle');
    setPrintError('');
    try {
      const result = await api.orders.addPayment(order.id, {
        method,
        amountCents: value,
        tipCents: lite ? 0 : tipCents,
        reference: lite ? null : reference.trim() || null,
      });
      setBill(result.bill);
      setAmount('');
      setTendered('');
      setTip('');
      setReference('');
      setSelectedLines([]);
      setCashClosed(false);
      setNotice({
        kind: 'success',
        text: result.closed
          ? 'Mesa cobrada y cerrada. ¡Listo!'
          : `Pago registrado: ${formatCents(value)}`,
      });
      if (result.closed) {
        setShowReceipt(true);
        if (settings?.autoPrint && settings.printerName) void printReceipt();
      }
      onChanged();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CASH_SESSION_CLOSED') {
        // La caja está cerrada: se ofrece abrir una nueva y cobrar.
        setCashClosed(true);
      } else {
        setNotice({
          kind: 'error',
          text: error instanceof ApiError ? error.message : 'No pudimos registrar el pago.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitPayment() {
    if (!canSubmit || amountCents === null) return;
    await registerPayment(amountCents);
  }

  async function openCashAndPay() {
    const cents = parsePesos(openingAmount);
    if (cents === null || cents < 0) {
      setNotice({ kind: 'error', text: 'Ingresá el fondo inicial de la caja nueva.' });
      return;
    }
    setBusy(true);
    try {
      await api.cash.open(cents);
      setCashClosed(false);
      setOpeningAmount('');
      const value = amountCents !== null && amountCents > 0 ? amountCents : dueCents;
      await registerPayment(value);
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos abrir la caja.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function removePayment(paymentId: string) {
    setBusy(true);
    try {
      const updated = await api.orders.removePayment(order.id, paymentId);
      setBill(updated);
      setNotice({ kind: 'success', text: 'Pago deshecho.' });
      onChanged();
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos deshacer el pago.',
      });
    } finally {
      setBusy(false);
    }
  }

  const paid = bill !== null && bill.dueCents === 0;

  return (
    <div className="bill-panel">
      {status === 'loading' && (
        <div className="admin-loading">
          <span className="spinner" />
          <p>Cargando la cuenta…</p>
        </div>
      )}

      {status === 'error' && (
        <div className="empty-state">
          <h2>No pudimos cargar la cuenta</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void loadBill()}>
            Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && bill && (
        <>
          <div className="bill-summary">
            <div>
              <span className="bill-label">Total</span>
              <strong>{formatCents(bill.totalCents)}</strong>
            </div>
            <div>
              <span className="bill-label">Pagado</span>
              <strong>{formatCents(bill.paidCents)}</strong>
            </div>
            <div className={dueCents > 0 ? 'bill-due' : 'bill-due is-paid'}>
              <span className="bill-label">Falta</span>
              <strong>{formatCents(bill.dueCents)}</strong>
            </div>
            {bill.tipCents > 0 && (
              <div>
                <span className="bill-label">Propina</span>
                <strong>{formatCents(bill.tipCents)}</strong>
              </div>
            )}
          </div>

          <ul className="bill-lines">
            {bill.lines.map((line) => (
              <li key={line.id} className={selectedLines.includes(line.id) ? 'is-selected' : ''}>
                <span className="bill-qty">{line.quantity}×</span>
                <div className="bill-line-body">
                  <strong>{line.productName}</strong>
                  {line.modifiers.length > 0 && <span>{line.modifiers.join(' · ')}</span>}
                </div>
                <span className="bill-line-total">{formatCents(line.totalCents)}</span>
              </li>
            ))}
            {bill.lines.length === 0 && <li className="bill-empty">La mesa no tiene ítems.</li>}
          </ul>

          {bill.payments.length > 0 && (
            <div className="bill-payments">
              <h3>Pagos registrados</h3>
              <ul>
                {bill.payments.map((payment) => (
                  <li key={payment.id}>
                    <span className="bill-method">{METHOD_LABELS[payment.method]}</span>
                    <strong>{formatCents(payment.amountCents)}</strong>
                    {payment.tipCents > 0 && <span>+ {formatCents(payment.tipCents)} propina</span>}
                    {payment.reference && <span className="bill-ref">{payment.reference}</span>}
                    <span className="bill-ref">
                      {formatTime(payment.paidAt)}
                      {payment.createdByName ? ` · ${payment.createdByName}` : ''}
                    </span>
                    {canCollect && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Deshacer pago"
                        disabled={busy}
                        onClick={() => void removePayment(payment.id)}
                      >
                        <TrashIcon size={15} />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {canCollect && bill.orderStatus === 'open' && (
            <>
              {!lite && (
                <div className="bill-split">
                  <div className="bill-split-block">
                    <h3>Dividir en partes iguales</h3>
                    <div className="bill-split-row">
                      <input
                        type="number"
                        min={2}
                        max={20}
                        value={parts}
                        onChange={(event) =>
                          setParts(Math.min(20, Math.max(2, Number(event.target.value) || 2)))
                        }
                        aria-label="Cantidad de partes"
                      />
                      <span>partes</span>
                      <div className="bill-split-chips">
                        {equalParts.amountsCents.slice(0, 6).map((value, index) => (
                          <button
                            key={index}
                            type="button"
                            className="chip"
                            onClick={() => setAmount(toPesos(value))}
                          >
                            {formatCents(value)}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="bill-split-block">
                    <h3>Dividir por ítems</h3>
                    <p className="muted">
                      Tocá los ítems de una persona para sumarlos.
                      {selectedLines.length > 0 && (
                        <>
                          {' '}
                          Seleccionado: <strong>{formatCents(selectedTotalCents)}</strong>
                        </>
                      )}
                    </p>
                    <div className="bill-line-picks">
                      {bill.lines.map((line) => (
                        <button
                          key={line.id}
                          type="button"
                          className={`chip ${selectedLines.includes(line.id) ? 'is-active' : ''}`}
                          onClick={() => toggleLine(line.id)}
                        >
                          {line.quantity}× {line.productName}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="button-small"
                      disabled={selectedLines.length === 0}
                      onClick={() => setAmount(toPesos(Math.min(selectedTotalCents, dueCents)))}
                    >
                      Usar {formatCents(Math.min(selectedTotalCents, dueCents))}
                    </button>
                  </div>
                </div>
              )}

              <div className="bill-form">
                <div className="bill-methods" role="radiogroup" aria-label="Método de pago">
                  {methods.map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={method === value}
                      className={`chip ${method === value ? 'is-active' : ''}`}
                      onClick={() => setMethod(value)}
                    >
                      {METHOD_LABELS[value]}
                    </button>
                  ))}
                </div>

                <div className="bill-fields">
                  <label>
                    <span>Importe</span>
                    <input
                      inputMode="decimal"
                      placeholder="0,00"
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                    />
                  </label>
                  {method === 'cash' && (
                    <label>
                      <span>¿Con cuánto paga?</span>
                      <input
                        inputMode="decimal"
                        placeholder="Pago justo"
                        value={tendered}
                        onChange={(event) => setTendered(event.target.value)}
                      />
                    </label>
                  )}
                  {!lite && (
                    <>
                      <label>
                        <span>Propina</span>
                        <input
                          inputMode="decimal"
                          placeholder="0,00"
                          value={tip}
                          onChange={(event) => setTip(event.target.value)}
                        />
                      </label>
                      <label>
                        <span>Referencia</span>
                        <input
                          placeholder="Cupón, transferencia…"
                          value={reference}
                          onChange={(event) => setReference(event.target.value)}
                        />
                      </label>
                    </>
                  )}
                </div>

                {method === 'cash' && (change !== null || cashShort) && (
                  <p className={`bill-hint ${cashShort ? 'is-error' : 'is-change'}`}>
                    {cashShort
                      ? `Falta ${formatCents((amountCents ?? 0) - (tenderedCents ?? 0))} para cubrir el importe.`
                      : `Vuelto: ${formatCents(change ?? 0)}`}
                  </p>
                )}

                {!lite && (
                  <div className="bill-tip-row">
                    <span>Propina rápida:</span>
                    {TIP_PERCENTS.map((percent) => (
                      <button
                        key={percent}
                        type="button"
                        className="chip"
                        onClick={() =>
                          setTip(
                            percent === 0 ? '' : toPesos(tipFromPercent(bill.totalCents, percent)),
                          )
                        }
                      >
                        {percent === 0 ? 'Sin propina' : `${percent}%`}
                      </button>
                    ))}
                  </div>
                )}

                {cashClosed ? (
                  <div className="bill-cash-closed">
                    <h3>La caja está cerrada</h3>
                    <p>¿Querés abrir una caja nueva para cobrar esta mesa?</p>
                    <div className="bill-fields">
                      <label>
                        <span>Fondo inicial</span>
                        <input
                          inputMode="decimal"
                          placeholder="0,00"
                          value={openingAmount}
                          onChange={(event) => setOpeningAmount(event.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        className="button-primary"
                        onClick={() => void openCashAndPay()}
                        disabled={busy}
                      >
                        {busy ? 'Abriendo…' : 'Abrir caja y cobrar'}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => setCashClosed(false)}
                    >
                      Ahora no
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      className="button-primary bill-submit"
                      disabled={!canSubmit}
                      onClick={() => void submitPayment()}
                    >
                      {busy
                        ? 'Registrando…'
                        : amountCents !== null && amountCents > 0
                          ? `Cobrar ${formatCents(amountCents)}`
                          : 'Cobrar'}
                    </button>
                    {amountCents !== null && amountCents > dueCents && (
                      <p className="bill-hint is-error">
                        El importe supera lo que falta ({formatCents(dueCents)}).
                      </p>
                    )}
                  </>
                )}
              </div>
            </>
          )}

          {paid && (
            <div className="bill-paid">
              <CheckIcon size={18} /> Cuenta saldada. Podés imprimir el comprobante no fiscal.
            </div>
          )}

          <div className="bill-receipt-actions">
            <button
              type="button"
              className="button-secondary"
              onClick={() => setShowReceipt((value) => !value)}
            >
              {showReceipt ? 'Ocultar comprobante' : 'Ver comprobante no fiscal'}
            </button>
            {printerName && bill.paidCents > 0 && (
              <button
                type="button"
                className="button-primary"
                onClick={() => void printReceipt()}
                disabled={printState === 'printing'}
              >
                {printState === 'printing'
                  ? 'Imprimiendo…'
                  : printState === 'ok'
                    ? 'Imprimir de nuevo'
                    : 'Imprimir comprobante'}
              </button>
            )}
            {showReceipt && (
              <button
                type="button"
                className={
                  printerName && bill.paidCents > 0 ? 'button-secondary' : 'button-primary'
                }
                onClick={() => window.print()}
              >
                {printerName && bill.paidCents > 0 ? 'PDF' : 'Imprimir / PDF'}
              </button>
            )}
          </div>

          {printState === 'printing' && (
            <p className="bill-hint">Enviando el comprobante a la impresora…</p>
          )}
          {printState === 'ok' && (
            <p className="bill-hint is-change">Comprobante impreso en &quot;{printerName}&quot;.</p>
          )}
          {printState === 'error' && (
            <p className="bill-hint is-error">
              {printError}{' '}
              <button
                type="button"
                className="link-button"
                onClick={() => void printReceipt()}
                disabled={busy}
              >
                Reintentar
              </button>
            </p>
          )}

          {showReceipt && <Receipt bill={bill} />}

          {notice && (
            <div
              className={`alert ${notice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
              role="status"
            >
              {notice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
              <span>{notice.text}</span>
            </div>
          )}

          <div className="bill-footer">
            <button type="button" className="button-secondary" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </>
      )}
    </div>
  );
}
