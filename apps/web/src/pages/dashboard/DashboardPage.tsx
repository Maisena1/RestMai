import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatCents, INGREDIENT_UNIT_LABELS, type DashboardSummary } from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { subscribeRealtime } from '../../lib/realtime';
import { formatTime } from '../../lib/format';
import { AlertIcon, CheckIcon, RefreshIcon } from '../../components/icons';

function todayRange(): { from: string; to: string; tzOffsetMinutes: number } {
  const nowDate = new Date();
  const start = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
    tzOffsetMinutes: nowDate.getTimezoneOffset(),
  };
}

function MetricCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: 'accent' | 'green' | 'amber';
}) {
  return (
    <article className={`dash-card ${tone ? `is-${tone}` : ''}`}>
      <span className="bill-label">{label}</span>
      <strong>{value}</strong>
      {detail && <span className="dash-card-detail">{detail}</span>}
    </article>
  );
}

function AlertsPanel({ summary }: { summary: DashboardSummary }) {
  const { alerts } = summary;
  const total =
    alerts.lowStock.length +
    alerts.delayedTables.length +
    alerts.wasteAnomalies.length +
    alerts.cashDifferences.length;

  return (
    <section className="panel dash-alerts">
      <div className="section-head">
        <h2>Alertas</h2>
        <span className="section-count">{total}</span>
      </div>
      {total === 0 ? (
        <p className="dash-clear">
          <CheckIcon size={17} /> Todo en orden: sin stock bajo, demoras ni diferencias de caja.
        </p>
      ) : (
        <ul className="dash-alert-list">
          {alerts.delayedTables.map((table) => (
            <li key={`table-${table.id}`} className="is-amber">
              <AlertIcon size={16} />
              <span>
                <strong>{table.name}</strong> lleva {table.minutesLate} min de demora en cocina.
              </span>
            </li>
          ))}
          {alerts.lowStock.map((item) => (
            <li key={`stock-${item.id}`} className="is-red">
              <AlertIcon size={16} />
              <span>
                <strong>{item.name}</strong>: quedan {item.stockQty}{' '}
                {INGREDIENT_UNIT_LABELS[item.unit]} (mínimo {item.minQty}). Reponer{' '}
                {item.suggestedQty}.
              </span>
            </li>
          ))}
          {alerts.wasteAnomalies.map((item) => (
            <li key={`waste-${item.ingredientId}`} className="is-red">
              <AlertIcon size={16} />
              <span>
                Merma alta de <strong>{item.name}</strong>: {item.wasteQty}{' '}
                {INGREDIENT_UNIT_LABELS[item.unit]} de {item.consumedQty} consumidas en 7 días.
              </span>
            </li>
          ))}
          {alerts.cashDifferences.map((item) => (
            <li key={`cash-${item.sessionId}`} className="is-amber">
              <AlertIcon size={16} />
              <span>
                Caja del {formatTime(item.openedAt)}: diferencia de{' '}
                <strong>{formatCents(item.differenceCents)}</strong>.
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  const load = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setStatus('loading');
    const { from, to, tzOffsetMinutes } = todayRange();
    try {
      const data = await api.dashboard.get(from, to, tzOffsetMinutes);
      setSummary(data);
      setStatus('ready');
    } catch (error) {
      setErrorMessage(error instanceof ApiError ? error.message : 'No pudimos cargar el panel.');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    let timer: number | null = null;
    const unsubscribe = subscribeRealtime((event) => {
      if (
        event.type !== 'order.updated' &&
        event.type !== 'tables.updated' &&
        event.type !== 'cash.updated'
      ) {
        return;
      }
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void load(false);
      }, 400);
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [load]);

  const hourData = useMemo(() => {
    const values = summary?.salesByHour ?? Array.from({ length: 24 }, () => 0);
    const max = Math.max(1, ...values);
    return values.map((value, hour) => ({ hour, value, ratio: value / max }));
  }, [summary]);

  const currentHour = new Date().getHours();

  return (
    <div className="page dash-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Panel del dueño · Fase 7</p>
          <h1>El día de un vistazo.</h1>
          <p className="page-lead">
            Ventas, mesas, cocina y alertas del local, calculadas con los pagos y pedidos reales de
            hoy.
          </p>
        </div>
        <div className="head-badges">
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void load(false)}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
        </div>
      </header>

      {status === 'loading' && (
        <div className="panel admin-loading">
          <span className="spinner" />
          <p>Calculando el día…</p>
        </div>
      )}

      {status === 'error' && (
        <div className="empty-state">
          <h2>No pudimos cargar el panel</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void load(true)}>
            Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && summary && (
        <>
          <div className="dash-cards">
            <MetricCard
              label="Ventas del día"
              value={formatCents(summary.salesCents)}
              detail={`${summary.paymentsCount} pagos · ${formatCents(summary.tipsCents)} de propina`}
              tone="accent"
            />
            <MetricCard
              label="Tickets"
              value={String(summary.ticketsCount)}
              detail="Mesas cobradas"
            />
            <MetricCard label="Ticket promedio" value={formatCents(summary.averageTicketCents)} />
            <MetricCard
              label="Mesas ocupadas"
              value={`${summary.occupiedTables} / ${summary.tablesCount}`}
              tone="amber"
            />
            <MetricCard
              label="Tiempo en cocina"
              value={
                summary.averageKitchenMinutes === null
                  ? '—'
                  : `${summary.averageKitchenMinutes} min`
              }
              detail="Promedio hasta marcar lista"
              tone="green"
            />
          </div>

          <div className="dash-main">
            <section className="panel dash-hours">
              <div className="section-head">
                <h2>Ventas por hora</h2>
              </div>
              <div className="dash-chart" role="img" aria-label="Ventas por hora del día">
                {hourData.map(({ hour, value, ratio }) => (
                  <div
                    key={hour}
                    className={`dash-bar ${hour === currentHour ? 'is-now' : ''} ${value > 0 ? 'has-value' : ''}`}
                  >
                    <span className="dash-bar-value">{value > 0 ? formatCents(value) : ''}</span>
                    <span className="dash-bar-track">
                      <span
                        className="dash-bar-fill"
                        style={{ height: `${Math.max(ratio * 100, value > 0 ? 4 : 0)}%` }}
                      />
                    </span>
                    <span className="dash-bar-hour">{String(hour).padStart(2, '0')}</span>
                  </div>
                ))}
              </div>
              <p className="dash-compare">
                {summary.previousWeekDeltaPercent === null
                  ? 'Sin ventas comparables del mismo día de la semana pasada.'
                  : `${
                      summary.previousWeekDeltaPercent >= 0 ? '▲' : '▼'
                    } ${Math.abs(summary.previousWeekDeltaPercent)}% contra el mismo día de la semana pasada (${formatCents(summary.previousWeekSalesCents)}).`}
              </p>
              {summary.salesByMethod.length > 0 && (
                <div className="dash-methods">
                  {summary.salesByMethod.map((item) => (
                    <span key={item.method} className="chip">
                      {item.method === 'cash'
                        ? 'Efectivo'
                        : item.method === 'card'
                          ? 'Tarjeta'
                          : item.method === 'transfer'
                            ? 'Transferencia'
                            : item.method === 'qr'
                              ? 'QR'
                              : 'Otro'}{' '}
                      · {formatCents(item.amountCents)}
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="panel dash-top">
              <div className="section-head">
                <h2>Más vendidos</h2>
              </div>
              {summary.topProducts.length === 0 ? (
                <p className="muted">Todavía no hay ventas cobradas hoy.</p>
              ) : (
                <ol className="dash-top-list">
                  {summary.topProducts.map((product, index) => (
                    <li key={product.productId}>
                      <span className="dash-rank">{index + 1}</span>
                      <span className="dash-top-name">{product.name}</span>
                      <span className="dash-top-qty">{product.quantity}×</span>
                      <strong>{formatCents(product.totalCents)}</strong>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          <AlertsPanel summary={summary} />
        </>
      )}
    </div>
  );
}
