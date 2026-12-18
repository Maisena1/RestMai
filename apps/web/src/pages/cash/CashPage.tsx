import { useCallback, useEffect, useState } from 'react';
import {
  canDeleteSales,
  canManageCash,
  formatCents,
  PAYMENT_METHOD_LABELS,
  pesosToCents,
  type BillSummary,
  type CashSessionSale,
  type CashSessionSummary,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../auth/useAuth';
import { formatTime } from '../../lib/format';
import { useLocationSettings } from '../../location/useLocationSettings';
import { subscribeRealtime } from '../../lib/realtime';
import { AlertIcon, CheckIcon, RefreshIcon, TrashIcon } from '../../components/icons';
import { Modal } from '../../components/Modal';
import { Receipt } from '../../components/Receipt';

function parsePesos(value: string): number | null {
  if (!value.trim()) return null;
  try {
    return pesosToCents(value);
  } catch {
    return null;
  }
}

function SessionSummary({ session }: { session: CashSessionSummary }) {
  return (
    <div className="cash-grid">
      <div className="cash-card">
        <span className="bill-label">Apertura</span>
        <strong>{formatCents(session.openingCents)}</strong>
        <span className="cash-card-sub">
          {formatTime(session.openedAt)}
          {session.openedByName ? ` · ${session.openedByName}` : ''}
        </span>
      </div>
      <div className="cash-card">
        <span className="bill-label">Efectivo esperado</span>
        <strong>{formatCents(session.expectedCashCents)}</strong>
        <span className="cash-card-sub">
          Apertura + efectivo {formatCents(session.cashSalesCents)} + propinas{' '}
          {formatCents(session.cashTipsCents)}
        </span>
      </div>
      <div className="cash-card">
        <span className="bill-label">Ventas del turno</span>
        <strong>{formatCents(session.totalSalesCents)}</strong>
        <span className="cash-card-sub">{session.paymentsCount} pagos</span>
      </div>
      <div className="cash-card">
        <span className="bill-label">Propinas</span>
        <strong>{formatCents(session.tipsCents)}</strong>
        <span className="cash-card-sub">En efectivo: {formatCents(session.cashTipsCents)}</span>
      </div>
    </div>
  );
}

export function CashPage() {
  const { user } = useAuth();
  const { settings } = useLocationSettings();
  const printerName = settings?.printerName ?? null;
  const canManage = Boolean(user && canManageCash(user.role));
  const canDelete = Boolean(user && canDeleteSales(user.role));
  const [current, setCurrent] = useState<CashSessionSummary | null>(null);
  const [sessions, setSessions] = useState<CashSessionSummary[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [opening, setOpening] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [closedResult, setClosedResult] = useState<CashSessionSummary | null>(null);
  const [salesSessionId, setSalesSessionId] = useState<string | null>(null);
  const [sales, setSales] = useState<CashSessionSale[] | null>(null);
  const [expandedSale, setExpandedSale] = useState<string | null>(null);
  const [bills, setBills] = useState<Record<string, BillSummary>>({});
  const [loadingBill, setLoadingBill] = useState<string | null>(null);
  const [saleToDelete, setSaleToDelete] = useState<CashSessionSale | null>(null);
  const [deletingSale, setDeletingSale] = useState(false);
  const [salesVersion, setSalesVersion] = useState(0);
  const [receiptBill, setReceiptBill] = useState<BillSummary | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [printNotice, setPrintNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const load = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setStatus('loading');
    try {
      const [openSession, history] = await Promise.all([api.cash.current(), api.cash.sessions(10)]);
      setCurrent(openSession);
      setSessions(history);
      setStatus('ready');
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'No pudimos cargar la caja.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    let timer: number | null = null;
    const unsubscribe = subscribeRealtime((event) => {
      if (event.type !== 'cash.updated') return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void load(false);
        setSalesVersion((version) => version + 1);
      }, 200);
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function openCash() {
    const cents = parsePesos(opening);
    if (cents === null || cents < 0) {
      setNotice({ kind: 'error', text: 'Ingresá el fondo inicial en pesos.' });
      return;
    }
    setBusy(true);
    try {
      const session = await api.cash.open(cents);
      setCurrent(session);
      setOpening('');
      setClosedResult(null);
      setSalesSessionId(session.id);
      setNotice({ kind: 'success', text: 'Caja abierta.' });
      await load(false);
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos abrir la caja.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function closeCash() {
    const cents = parsePesos(counted);
    if (cents === null || cents < 0) {
      setNotice({ kind: 'error', text: 'Ingresá el efectivo contado.' });
      return;
    }
    setBusy(true);
    try {
      const session = await api.cash.close(cents, notes.trim() || null);
      setCurrent(null);
      setClosedResult(session);
      setCounted('');
      setNotes('');
      setNotice({ kind: 'success', text: 'Caja cerrada. Revisá la diferencia del arqueo.' });
      await load(false);
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos cerrar la caja.',
      });
    } finally {
      setBusy(false);
    }
  }

  // El turno abierto (o el último cerrado) es el que se muestra por defecto.
  useEffect(() => {
    if (current && !salesSessionId) setSalesSessionId(current.id);
  }, [current, salesSessionId]);

  useEffect(() => {
    if (!salesSessionId) {
      setSales(null);
      return;
    }
    let active = true;
    setSales(null);
    setExpandedSale(null);
    api.cash
      .sessionSales(salesSessionId)
      .then((list) => {
        if (active) setSales(list);
      })
      .catch(() => {
        if (active) setSales([]);
      });
    return () => {
      active = false;
    };
  }, [salesSessionId, salesVersion]);

  async function toggleSale(sale: CashSessionSale) {
    if (expandedSale === sale.orderId) {
      setExpandedSale(null);
      return;
    }
    setExpandedSale(sale.orderId);
    if (!bills[sale.orderId]) {
      setLoadingBill(sale.orderId);
      try {
        const billData = await api.orders.bill(sale.orderId);
        setBills((prev) => ({ ...prev, [sale.orderId]: billData }));
      } catch (error) {
        setNotice({
          kind: 'error',
          text: error instanceof ApiError ? error.message : 'No pudimos cargar la cuenta.',
        });
      } finally {
        setLoadingBill(null);
      }
    }
  }

  async function reprint(sale: CashSessionSale) {
    try {
      const billData = bills[sale.orderId] ?? (await api.orders.bill(sale.orderId));
      setBills((prev) => ({ ...prev, [sale.orderId]: billData }));
      setReceiptBill(billData);
      setPrintNotice(null);
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos cargar el comprobante.',
      });
    }
  }

  async function printReceipt(bill: BillSummary) {
    setPrintingReceipt(true);
    setPrintNotice(null);
    try {
      const result = await api.orders.print(bill.orderId);
      setPrintNotice({
        kind: 'success',
        text: `Comprobante enviado a "${result.printerName}".`,
      });
    } catch (error) {
      setPrintNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos imprimir el comprobante.',
      });
    } finally {
      setPrintingReceipt(false);
    }
  }

  async function confirmDeleteSale() {
    if (!saleToDelete) return;
    const sale = saleToDelete;
    setDeletingSale(true);
    try {
      await api.orders.removeSale(sale.orderId);
      setSaleToDelete(null);
      setExpandedSale((currentId) => (currentId === sale.orderId ? null : currentId));
      setBills((prev) => {
        const next = { ...prev };
        delete next[sale.orderId];
        return next;
      });
      setReceiptBill((currentBill) => (currentBill?.orderId === sale.orderId ? null : currentBill));
      setNotice({ kind: 'success', text: 'Venta borrada.' });
      setSalesVersion((version) => version + 1);
      await load(false);
    } catch (error) {
      setSaleToDelete(null);
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos borrar la venta.',
      });
    } finally {
      setDeletingSale(false);
    }
  }

  const difference = closedResult?.differenceCents ?? null;

  return (
    <div className="page cash-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Caja y cobros · Fase 4</p>
          <h1>{current ? 'Caja abierta.' : 'Abrí la caja para empezar.'}</h1>
          <p className="page-lead">
            El efectivo esperado se calcula con el fondo inicial más las ventas y propinas en
            efectivo del turno. Al cerrar se compara con el arqueo.
          </p>
        </div>
        <div className="head-badges">
          <span className={`status-chip ${current ? 'status-chip-live' : ''}`}>
            <span className="status-dot" aria-hidden="true" />
            {current ? 'Turno en curso' : 'Sin turno abierto'}
          </span>
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void load(false)}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
        </div>
      </header>

      {notice && (
        <div
          className={`alert ${notice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
          role="status"
        >
          {notice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
          <span>{notice.text}</span>
        </div>
      )}

      {status === 'loading' && (
        <div className="panel admin-loading">
          <span className="spinner" />
          <p>Cargando la caja…</p>
        </div>
      )}

      {status === 'error' && (
        <div className="empty-state">
          <h2>No pudimos cargar la caja</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void load(true)}>
            Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && (
        <>
          {current ? (
            <>
              <SessionSummary session={current} />

              <section className="panel cash-sales">
                <div className="section-head">
                  <h2>Ventas del turno</h2>
                  <span className="section-count">{sales?.length ?? 0}</span>
                </div>
                {sales === null ? (
                  <div className="admin-loading">
                    <span className="spinner" />
                  </div>
                ) : sales.length === 0 ? (
                  <p className="muted">Todavía no hay ventas en este turno.</p>
                ) : (
                  <ul className="cash-sale-list">
                    {sales.map((sale) => (
                      <li
                        key={sale.orderId}
                        className={expandedSale === sale.orderId ? 'is-open' : ''}
                      >
                        <button
                          type="button"
                          className="cash-sale-row"
                          onClick={() => void toggleSale(sale)}
                          aria-expanded={expandedSale === sale.orderId}
                        >
                          <span className="cash-sale-table">{sale.tableName}</span>
                          <span className="cash-sale-time">{formatTime(sale.paidAt)}</span>
                          <span className="cash-sale-methods">
                            {sale.methods
                              .map((method) => PAYMENT_METHOD_LABELS[method])
                              .join(' + ')}
                          </span>
                          {sale.tipCents > 0 && (
                            <span className="cash-sale-tip">
                              + {formatCents(sale.tipCents)} propina
                            </span>
                          )}
                          <strong>{formatCents(sale.paidCents)}</strong>
                          <span className="cash-sale-chevron" aria-hidden="true">
                            {expandedSale === sale.orderId ? '−' : '+'}
                          </span>
                        </button>

                        {expandedSale === sale.orderId && (
                          <div className="cash-sale-detail">
                            {loadingBill === sale.orderId ? (
                              <div className="admin-loading">
                                <span className="spinner" />
                              </div>
                            ) : bills[sale.orderId] ? (
                              <ul className="cash-sale-items">
                                {bills[sale.orderId]!.lines.map((line) => (
                                  <li key={line.id}>
                                    <span>
                                      {line.quantity}× {line.productName}
                                    </span>
                                    <span>{formatCents(line.totalCents)}</span>
                                  </li>
                                ))}
                              </ul>
                            ) : null}

                            <ul className="cash-sale-payments">
                              {sale.payments.map((payment) => (
                                <li key={payment.id}>
                                  <span className="bill-method">
                                    {PAYMENT_METHOD_LABELS[payment.method]}
                                  </span>
                                  <span>{formatTime(payment.paidAt)}</span>
                                  {payment.createdByName && <span>{payment.createdByName}</span>}
                                  {payment.reference && (
                                    <span className="bill-ref">{payment.reference}</span>
                                  )}
                                  <strong>{formatCents(payment.amountCents)}</strong>
                                </li>
                              ))}
                            </ul>

                            <div className="cash-sale-actions">
                              <button
                                type="button"
                                className="button-small"
                                onClick={() => void reprint(sale)}
                              >
                                Reimprimir comprobante
                              </button>
                              {canDelete && sale.orderStatus === 'closed' && (
                                <button
                                  type="button"
                                  className="button-small is-danger"
                                  onClick={() => setSaleToDelete(sale)}
                                >
                                  <TrashIcon size={15} /> Borrar venta
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {Object.entries({
                Efectivo: current.cashSalesCents,
                Tarjeta: current.cardSalesCents,
                Transferencia: current.transferSalesCents,
                QR: current.qrSalesCents,
                Otro: current.otherSalesCents,
              }).some(([, value]) => value > 0) && (
                <div className="panel cash-breakdown">
                  <h2>Ventas por método</h2>
                  <ul>
                    {(
                      [
                        ['Efectivo', current.cashSalesCents],
                        ['Tarjeta', current.cardSalesCents],
                        ['Transferencia', current.transferSalesCents],
                        ['QR', current.qrSalesCents],
                        ['Otro', current.otherSalesCents],
                      ] as const
                    )
                      .filter(([, value]) => value > 0)
                      .map(([label, value]) => (
                        <li key={label}>
                          <span>{label}</span>
                          <strong>{formatCents(value)}</strong>
                        </li>
                      ))}
                  </ul>
                </div>
              )}

              {canManage ? (
                <section className="panel cash-close">
                  <h2>Cerrar caja</h2>
                  <p className="muted">
                    Contá el efectivo de la caja y cargalo acá. La diferencia se calcula contra los{' '}
                    {formatCents(current.expectedCashCents)} esperados.
                  </p>
                  <div className="cash-close-fields">
                    <label>
                      <span>Efectivo contado</span>
                      <input
                        inputMode="decimal"
                        placeholder="0,00"
                        value={counted}
                        onChange={(event) => setCounted(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>Notas (opcional)</span>
                      <input
                        placeholder="Ej.: faltó vuelto, retiro, etc."
                        value={notes}
                        onChange={(event) => setNotes(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="button-primary"
                      disabled={busy}
                      onClick={() => void closeCash()}
                    >
                      {busy ? 'Cerrando…' : 'Cerrar caja'}
                    </button>
                  </div>
                </section>
              ) : (
                <p className="muted">Tu rol puede consultar la caja pero no abrirla ni cerrarla.</p>
              )}
            </>
          ) : (
            <>
              {canManage ? (
                <section className="panel cash-open">
                  <h2>Abrir caja</h2>
                  <p className="muted">
                    Ingresá el fondo inicial (la plata con la que arranca el turno).
                  </p>
                  <div className="cash-open-fields">
                    <label>
                      <span>Fondo inicial</span>
                      <input
                        inputMode="decimal"
                        placeholder="0,00"
                        value={opening}
                        onChange={(event) => setOpening(event.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="button-primary"
                      disabled={busy}
                      onClick={() => void openCash()}
                    >
                      {busy ? 'Abriendo…' : 'Abrir caja'}
                    </button>
                  </div>
                </section>
              ) : (
                <p className="muted">
                  No hay una caja abierta. Pedile a caja o a un encargado que la abra.
                </p>
              )}

              {difference !== null && closedResult && (
                <section
                  className={`panel cash-difference ${difference === 0 ? 'is-even' : 'is-off'}`}
                >
                  <h2>Arqueo del turno cerrado</h2>
                  <div className="cash-difference-row">
                    <div>
                      <span className="bill-label">Esperado</span>
                      <strong>{formatCents(closedResult.expectedCashCents)}</strong>
                    </div>
                    <div>
                      <span className="bill-label">Contado</span>
                      <strong>{formatCents(closedResult.countedCents ?? 0)}</strong>
                    </div>
                    <div>
                      <span className="bill-label">Diferencia</span>
                      <strong>{formatCents(difference)}</strong>
                    </div>
                  </div>
                  <p>
                    {difference === 0
                      ? 'La caja cerró justa: el arqueo coincide con lo esperado.'
                      : difference > 0
                        ? `Sobran ${formatCents(difference)} en la caja.`
                        : `Faltan ${formatCents(Math.abs(difference))} en la caja.`}
                  </p>
                </section>
              )}
            </>
          )}

          <section className="panel cash-history">
            <h2>Últimos turnos</h2>
            {sessions.length === 0 ? (
              <p className="muted">Todavía no hay turnos de caja.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Apertura</th>
                      <th>Estado</th>
                      <th>Fondo</th>
                      <th>Ventas</th>
                      <th>Esperado</th>
                      <th>Contado</th>
                      <th>Diferencia</th>
                      <th aria-label="Acciones" />
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((session) => (
                      <tr key={session.id}>
                        <td>{formatTime(session.openedAt)}</td>
                        <td>
                          <span
                            className={`status-chip ${session.status === 'open' ? 'status-chip-live' : ''}`}
                          >
                            {session.status === 'open' ? 'Abierta' : 'Cerrada'}
                          </span>
                        </td>
                        <td>{formatCents(session.openingCents)}</td>
                        <td>{formatCents(session.totalSalesCents)}</td>
                        <td>{formatCents(session.expectedCashCents)}</td>
                        <td>
                          {session.countedCents === null ? '—' : formatCents(session.countedCents)}
                        </td>
                        <td
                          className={
                            session.differenceCents === null || session.differenceCents === 0
                              ? ''
                              : 'cash-diff'
                          }
                        >
                          {session.differenceCents === null
                            ? '—'
                            : formatCents(session.differenceCents)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="button-small"
                            onClick={() => setSalesSessionId(session.id)}
                          >
                            Ver ventas
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {saleToDelete && (
        <Modal
          title="Borrar venta"
          subtitle={`${saleToDelete.tableName} · ${formatCents(saleToDelete.paidCents)}`}
          onClose={() => {
            if (!deletingSale) setSaleToDelete(null);
          }}
          footer={
            <>
              <button
                type="button"
                className="button-secondary"
                disabled={deletingSale}
                onClick={() => setSaleToDelete(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="button-primary is-danger"
                disabled={deletingSale}
                onClick={() => void confirmDeleteSale()}
              >
                {deletingSale ? 'Borrando…' : 'Borrar venta'}
              </button>
            </>
          }
        >
          <p>
            Se va a borrar <strong>definitivamente</strong> la venta de{' '}
            <strong>{saleToDelete.tableName}</strong> por{' '}
            <strong>{formatCents(saleToDelete.paidCents)}</strong>.
          </p>
          <p className="muted">
            Desaparece de la caja, del historial y del dashboard, se devuelve el stock consumido y
            se recalcula el arqueo del turno si ya estaba cerrado. No se puede deshacer.
          </p>
        </Modal>
      )}

      {receiptBill && (
        <Modal
          title="Comprobante no fiscal"
          subtitle={`${receiptBill.locationName} · ${receiptBill.tableName}`}
          onClose={() => setReceiptBill(null)}
        >
          <Receipt bill={receiptBill} />
          <div className="bill-receipt-actions">
            {printerName && (
              <button
                type="button"
                className="button-primary"
                onClick={() => void printReceipt(receiptBill)}
                disabled={printingReceipt}
              >
                {printingReceipt ? 'Imprimiendo…' : 'Imprimir comprobante'}
              </button>
            )}
            <button
              type="button"
              className={printerName ? 'button-secondary' : 'button-primary'}
              onClick={() => window.print()}
            >
              {printerName ? 'PDF' : 'Imprimir / PDF'}
            </button>
          </div>
          {printNotice && (
            <div
              className={`alert ${printNotice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
              role="status"
            >
              {printNotice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
              <span>{printNotice.text}</span>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
