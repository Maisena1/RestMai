import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  canManageCatalog,
  formatCents,
  type KitchenBoard,
  type KitchenTicket,
  type LocationSettings,
  type Station,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../auth/useAuth';
import {
  subscribeRealtime,
  subscribeRealtimeStatus,
  type RealtimeStatus,
} from '../../lib/realtime';
import { formatTime } from '../../lib/format';
import { AlertIcon, CheckIcon, CupIcon, FlameIcon, RefreshIcon } from '../../components/icons';

const STATION_LABELS: Record<Station, string> = {
  kitchen: 'Cocina',
  bar: 'Barra',
};

function elapsedSeconds(sentAt: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(sentAt).getTime()) / 1000));
}

function formatClock(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function isLate(ticket: KitchenTicket, seconds: number): boolean {
  return ticket.status !== 'ready' && seconds > ticket.targetMinutes * 60;
}

function TicketCard({
  ticket,
  now,
  busy,
  onStart,
  onReady,
}: {
  ticket: KitchenTicket;
  now: number;
  busy: boolean;
  onStart: (ticket: KitchenTicket) => void;
  onReady: (ticket: KitchenTicket) => void;
}) {
  const seconds = Math.max(0, Math.floor((now - new Date(ticket.sentAt).getTime()) / 1000));
  const late = isLate(ticket, seconds);
  const lateMinutes = late ? Math.floor(seconds / 60) - ticket.targetMinutes : 0;

  return (
    <article className={`kds-ticket is-${ticket.status} ${late ? 'is-late' : ''}`}>
      <header className="kds-ticket-head">
        <div className="kds-ticket-title">
          <span className="kds-table">{ticket.tableName}</span>
          <span className="kds-number">#{ticket.number}</span>
        </div>
        <div className="kds-timer">
          <span className={late ? 'kds-clock is-late' : 'kds-clock'}>{formatClock(seconds)}</span>
          {late && <span className="kds-late-badge">Demora +{lateMinutes} min</span>}
        </div>
      </header>

      <div className="kds-meta">
        <span>{ticket.guestCount} pers.</span>
        <span>{formatTime(ticket.sentAt)}</span>
        {ticket.sentByName && <span>{ticket.sentByName}</span>}
        <span>Objetivo {ticket.targetMinutes} min</span>
      </div>

      <ul className="kds-items">
        {ticket.items.map((item) => (
          <li key={item.id} className={`kds-item kds-item-${item.status}`}>
            <div className="kds-item-line">
              <span className="kds-qty">{item.quantity}×</span>
              <strong>{item.productName}</strong>
              <span className="kds-item-price">{formatCents(item.totalCents)}</span>
            </div>
            {item.modifiers.length > 0 && (
              <p className="kds-modifiers">
                {item.modifiers.map((modifier) => modifier.name).join(' · ')}
              </p>
            )}
            {item.notes && <p className="kds-note">Nota: {item.notes}</p>}
          </li>
        ))}
      </ul>

      <footer className="kds-ticket-foot">
        {ticket.status === 'pending' && (
          <button
            type="button"
            className="button-primary kds-action"
            onClick={() => onStart(ticket)}
            disabled={busy}
          >
            <FlameIcon size={17} /> Empezar
          </button>
        )}
        {ticket.status === 'in_progress' && (
          <button
            type="button"
            className="button-primary kds-action kds-action-ready"
            onClick={() => onReady(ticket)}
            disabled={busy}
          >
            <CheckIcon size={18} /> Marcar listo
          </button>
        )}
        {ticket.status === 'ready' && (
          <span className="kds-ready-note">
            <CheckIcon size={17} /> Avisado al mozo
          </span>
        )}
      </footer>
    </article>
  );
}

export function KitchenPage() {
  const { user } = useAuth();
  const [station, setStation] = useState<Station>('kitchen');
  const [board, setBoard] = useState<KitchenBoard | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [connection, setConnection] = useState<RealtimeStatus>('closed');
  const [hideReady, setHideReady] = useState(false);
  const [settings, setSettings] = useState<LocationSettings | null>(null);
  const [targetDraft, setTargetDraft] = useState('15');
  const [savingTarget, setSavingTarget] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);

  const isManager = Boolean(user && canManageCatalog(user.role));

  const loadBoard = useCallback(
    async (showSpinner: boolean) => {
      if (showSpinner) setStatus('loading');
      try {
        const data = await api.kitchen.board(station);
        setBoard(data);
        setStatus('ready');
      } catch (error) {
        setErrorMessage(
          error instanceof ApiError ? error.message : 'No pudimos cargar las comandas.',
        );
        setStatus('error');
      }
    },
    [station],
  );

  useEffect(() => {
    void loadBoard(true);
  }, [loadBoard]);

  useEffect(() => {
    const unsubscribe = subscribeRealtime((event) => {
      if (event.type === 'kitchen.updated') void loadBoard(false);
    });
    return unsubscribe;
  }, [loadBoard]);

  useEffect(() => subscribeRealtimeStatus(setConnection), []);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadBoard(false);
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [loadBoard]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    let active = true;
    api.settings
      .get()
      .then((data) => {
        if (!active) return;
        setSettings(data);
        setTargetDraft(String(data.prepTargetMinutes));
      })
      .catch(() => {
        // El objetivo es informativo: si falla, la pantalla sigue usable.
      });
    return () => {
      active = false;
    };
  }, []);

  const groups = useMemo(() => {
    const tickets = board?.tickets ?? [];
    const visible = hideReady ? tickets.filter((ticket) => ticket.status !== 'ready') : tickets;
    return {
      pending: visible.filter((ticket) => ticket.status === 'pending'),
      in_progress: visible.filter((ticket) => ticket.status === 'in_progress'),
      ready: visible.filter((ticket) => ticket.status === 'ready'),
    };
  }, [board, hideReady]);

  const lateCount = useMemo(() => {
    const tickets = board?.tickets ?? [];
    return tickets.filter((ticket) => isLate(ticket, elapsedSeconds(ticket.sentAt))).length;
  }, [board]);

  async function transition(ticket: KitchenTicket, action: 'start' | 'ready') {
    setBusyTicketId(ticket.id);
    setNotice(null);
    try {
      if (action === 'start') await api.kitchen.start(ticket.id);
      else await api.kitchen.ready(ticket.id);
      await loadBoard(false);
    } catch (error) {
      setNotice(error instanceof ApiError ? error.message : 'No pudimos actualizar la comanda.');
    } finally {
      setBusyTicketId(null);
    }
  }

  async function saveTarget() {
    const parsed = Number(targetDraft);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
      setTargetError('Usá un número entero entre 1 y 120 minutos.');
      return;
    }
    setSavingTarget(true);
    setTargetError(null);
    try {
      const updated = await api.settings.update({ prepTargetMinutes: parsed });
      setSettings(updated);
      setTargetDraft(String(updated.prepTargetMinutes));
      await loadBoard(false);
    } catch (error) {
      setTargetError(error instanceof ApiError ? error.message : 'No pudimos guardar el objetivo.');
    } finally {
      setSavingTarget(false);
    }
  }

  const connectionLabel =
    connection === 'open'
      ? 'En vivo'
      : connection === 'connecting'
        ? 'Conectando…'
        : 'Sin conexión';

  const stationTickets = board?.tickets ?? [];

  return (
    <div className="page kds-page">
      <header className="page-head kds-head">
        <div>
          <p className="eyebrow">Cocina y barra · Fase 3</p>
          <h1>Comandas en vivo.</h1>
          <p className="page-lead">
            {status === 'ready'
              ? `${groups.pending.length + groups.in_progress.length} en curso · ${
                  groups.ready.length
                } listas${lateCount > 0 ? ` · ${lateCount} demoradas` : ''}`
              : 'Cargando la pantalla de cocina…'}
          </p>
        </div>
        <div className="head-badges">
          <span className={`status-chip status-chip-ws is-${connection}`}>
            <span className="status-dot" aria-hidden="true" /> {connectionLabel}
          </span>
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void loadBoard(false)}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
        </div>
      </header>

      <div className="kds-toolbar">
        <div className="chip-row" role="tablist" aria-label="Estación">
          {(Object.keys(STATION_LABELS) as Station[]).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={station === value}
              className={`chip ${station === value ? 'is-active' : ''}`}
              onClick={() => setStation(value)}
            >
              {value === 'kitchen' ? <FlameIcon size={16} /> : <CupIcon size={16} />}
              {STATION_LABELS[value]}
              {station === value && <span className="chip-count">{stationTickets.length}</span>}
            </button>
          ))}
        </div>

        <div className="kds-tools">
          <button
            type="button"
            className={`chip ${hideReady ? 'is-active' : ''}`}
            onClick={() => setHideReady((value) => !value)}
            aria-pressed={hideReady}
          >
            {hideReady ? 'Mostrar listas' : 'Ocultar listas'}
          </button>

          {isManager ? (
            <div className="kds-target">
              <label htmlFor="kds-target-minutes">Objetivo</label>
              <input
                id="kds-target-minutes"
                type="number"
                min={1}
                max={120}
                value={targetDraft}
                onChange={(event) => setTargetDraft(event.target.value)}
              />
              <span>min</span>
              <button
                type="button"
                className="button-small"
                onClick={() => void saveTarget()}
                disabled={savingTarget || targetDraft === String(settings?.prepTargetMinutes ?? '')}
              >
                {savingTarget ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
          ) : (
            settings && (
              <span className="kds-target-flat">Objetivo {settings.prepTargetMinutes} min</span>
            )
          )}
        </div>
      </div>

      {targetError && <div className="alert alert-error">{targetError}</div>}
      {notice && (
        <div className="alert alert-error" role="alert">
          <AlertIcon size={18} /> <span>{notice}</span>
        </div>
      )}

      {status === 'loading' && (
        <div className="kds-board">
          {Array.from({ length: 3 }, (_, column) => (
            <div key={column} className="kds-column">
              <div className="kds-column-head">
                <span className="spinner" />
              </div>
              <div className="kds-ticket-skeleton" />
            </div>
          ))}
        </div>
      )}

      {status === 'error' && (
        <div className="empty-state">
          <h2>No pudimos cargar las comandas</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void loadBoard(true)}>
            <RefreshIcon size={18} /> Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && (
        <>
          {board && board.tickets.length === 0 ? (
            <div className="empty-state">
              <h2>{STATION_LABELS[station]} al día</h2>
              <p>
                No hay comandas pendientes. Cuando el mozo envíe un pedido, aparece acá al instante.
              </p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => void loadBoard(false)}
              >
                <RefreshIcon size={18} /> Buscar comandas
              </button>
            </div>
          ) : (
            <div className="kds-board">
              {(
                [
                  ['pending', 'Nuevas'],
                  ['in_progress', 'En preparación'],
                  ['ready', 'Listas'],
                ] as const
              ).map(([key, label]) => {
                const tickets = groups[key];
                return (
                  <section key={key} className={`kds-column is-${key}`} aria-label={label}>
                    <div className="kds-column-head">
                      <h2>{label}</h2>
                      <span className="section-count">{tickets.length}</span>
                    </div>
                    <div className="kds-column-body">
                      {tickets.length === 0 ? (
                        <p className="kds-empty">
                          {key === 'pending'
                            ? 'Sin comandas nuevas'
                            : key === 'in_progress'
                              ? 'Nada en el fuego'
                              : 'Sin comandas listas'}
                        </p>
                      ) : (
                        tickets.map((ticket) => (
                          <TicketCard
                            key={ticket.id}
                            ticket={ticket}
                            now={now}
                            busy={busyTicketId === ticket.id}
                            onStart={(value) => void transition(value, 'start')}
                            onReady={(value) => void transition(value, 'ready')}
                          />
                        ))
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
