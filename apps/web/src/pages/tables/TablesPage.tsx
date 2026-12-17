import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  canManageCatalog,
  formatCents,
  type AreaWithTables,
  type TableWithOrder,
} from '@restmai/shared';
import { useAuth } from '../../auth/useAuth';
import { ApiError, api } from '../../lib/api';
import { formatElapsed } from '../../lib/format';
import { subscribeRealtime } from '../../lib/realtime';
import { Modal } from '../../components/Modal';
import { RefreshIcon, SearchIcon, SlidersIcon, XIcon } from '../../components/icons';

const STATUS_LABELS: Record<TableWithOrder['status'], string> = {
  free: 'Libre',
  occupied: 'Ocupada',
  delayed: 'Demorada',
  bill_requested: 'Pidió cuenta',
};

function timeBadge(table: TableWithOrder): string {
  if (!table.openOrder) return `${table.seats} cubiertos`;
  return formatElapsed(table.openOrder.openedAt);
}

export function TablesPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManageRoom = user ? canManageCatalog(user.role) : false;
  const [areas, setAreas] = useState<AreaWithTables[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState<TableWithOrder | null>(null);
  const [guestCount, setGuestCount] = useState(2);
  const [openError, setOpenError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setStatus('loading');
    try {
      const data = await api.tables.list();
      setAreas(data);
      setStatus('ready');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiError ? error.message : 'No pudimos cargar el salón. Probá de nuevo.',
      );
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(false);
    }, 20_000);
    return () => window.clearInterval(interval);
  }, [load]);

  useEffect(() => {
    let timer: number | null = null;
    const unsubscribe = subscribeRealtime((event) => {
      if (event.type !== 'tables.updated' && event.type !== 'order.updated') return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void load(false);
      }, 250);
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [load]);

  const tables = useMemo(() => areas.flatMap((area) => area.tables), [areas]);
  const counts = useMemo(
    () => ({
      free: tables.filter((table) => table.status === 'free').length,
      occupied: tables.filter((table) => table.status !== 'free').length,
    }),
    [tables],
  );

  const visibleAreas = useMemo(() => {
    const term = query.trim().toLowerCase();
    return areas
      .filter((area) => areaFilter === 'all' || area.id === areaFilter)
      .map((area) => ({
        ...area,
        tables: area.tables.filter((table) => {
          if (!term) return true;
          return (
            table.name.toLowerCase().includes(term) ||
            (table.openOrder?.id ?? '').toLowerCase().includes(term)
          );
        }),
      }))
      .filter((area) => area.tables.length > 0);
  }, [areas, areaFilter, query]);

  function handleTableClick(table: TableWithOrder) {
    if (table.openOrder) {
      navigate(`/orders/${table.openOrder.id}`);
      return;
    }
    setOpening(table);
    setGuestCount(Math.min(4, table.seats));
    setOpenError(null);
  }

  async function openTable() {
    if (!opening) return;
    setSaving(true);
    setOpenError(null);
    try {
      const order = await api.orders.open(opening.id, guestCount);
      navigate(`/orders/${order.id}`);
    } catch (error) {
      setOpenError(
        error instanceof ApiError ? error.message : 'No pudimos abrir la mesa. Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page tables-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Salón · Fase 2</p>
          <h1>El Salon Del Cafe</h1>
          <p className="page-lead">
            {status === 'ready'
              ? `${counts.free} mesas libres · ${counts.occupied} con pedido abierto`
              : 'Cargando el estado de las mesas…'}
          </p>
        </div>
        <div className="head-badges">
          <span className="status-chip status-chip-live">
            <span className="status-dot" aria-hidden="true" /> En línea
          </span>
          {canManageRoom && (
            <button
              type="button"
              className="button-primary button-compact"
              onClick={() => navigate('/admin?tab=salon')}
            >
              <SlidersIcon size={16} /> Administrar mesas
            </button>
          )}
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void load(false)}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
        </div>
      </header>

      <div className="menu-toolbar">
        <label className="search-field">
          <SearchIcon size={19} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar mesa…"
            aria-label="Buscar mesa"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="Limpiar búsqueda"
            >
              <XIcon size={16} />
            </button>
          )}
        </label>
        <div className="legend">
          <span className="legend-item">
            <span className="legend-dot legend-free" aria-hidden="true" /> Libre
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-busy" aria-hidden="true" /> Ocupada
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-late" aria-hidden="true" /> Demorada
          </span>
        </div>
      </div>

      <div className="chip-row" role="tablist" aria-label="Áreas del salón">
        <button
          type="button"
          role="tab"
          aria-selected={areaFilter === 'all'}
          className={`chip ${areaFilter === 'all' ? 'is-active' : ''}`}
          onClick={() => setAreaFilter('all')}
        >
          Todas
          <span className="chip-count">{tables.length}</span>
        </button>
        {areas.map((area) => (
          <button
            key={area.id}
            type="button"
            role="tab"
            aria-selected={areaFilter === area.id}
            className={`chip ${areaFilter === area.id ? 'is-active' : ''}`}
            onClick={() => setAreaFilter(area.id)}
          >
            {area.name}
            <span className="chip-count">{area.tables.length}</span>
          </button>
        ))}
      </div>

      {status === 'loading' && (
        <div className="table-grid" aria-busy="true">
          {Array.from({ length: 8 }, (_, index) => (
            <div className="table-card-skeleton" key={index} />
          ))}
        </div>
      )}

      {status === 'error' && (
        <div className="empty-state">
          <h2>No pudimos cargar el salón</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void load(true)}>
            <RefreshIcon size={18} /> Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && visibleAreas.length === 0 && (
        <div className="empty-state">
          <h2>No encontramos mesas</h2>
          <p>Probá con otra búsqueda o quitá el filtro de área.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setQuery('');
              setAreaFilter('all');
            }}
          >
            Ver todo el salón
          </button>
        </div>
      )}

      {status === 'ready' && (
        <div className="areas">
          {visibleAreas.map((area) => (
            <section key={area.id} className="area-section" aria-labelledby={`area-${area.id}`}>
              <div className="section-row">
                <h2 id={`area-${area.id}`}>{area.name}</h2>
                <span className="section-count">{area.tables.length}</span>
              </div>
              <div className="table-grid">
                {area.tables.map((table) => {
                  const occupied = table.status !== 'free';
                  return (
                    <button
                      key={table.id}
                      type="button"
                      className={`table-card is-${table.status}`}
                      onClick={() => handleTableClick(table)}
                      aria-label={
                        occupied
                          ? `${table.name}, ${STATUS_LABELS[table.status]}, abrir pedido`
                          : `${table.name}, libre, abrir mesa`
                      }
                    >
                      <div className="table-card-head">
                        <span className="table-name">{table.name}</span>
                        <span className={`table-status table-status-${table.status}`}>
                          {STATUS_LABELS[table.status]}
                        </span>
                      </div>
                      <span className="table-seats">
                        {table.seats} {table.seats === 1 ? 'cubierto' : 'cubiertos'}
                      </span>

                      {occupied && table.openOrder ? (
                        <div className="table-order">
                          <div className="table-order-line">
                            <span>
                              {table.openOrder.itemCount}{' '}
                              {table.openOrder.itemCount === 1 ? 'ítem' : 'ítems'} ·{' '}
                              {table.openOrder.guestCount} pers.
                            </span>
                            <strong>{formatCents(table.openOrder.totalCents)}</strong>
                          </div>
                          <div className="table-order-foot">
                            <span>{timeBadge(table)}</span>
                            {table.openOrder.pendingItemCount > 0 && (
                              <span className="pending-badge">
                                {table.openOrder.pendingItemCount} sin enviar
                              </span>
                            )}
                            <span className="see-detail">Ver pedido →</span>
                          </div>
                        </div>
                      ) : (
                        <div className="table-free-cta">
                          <span>{timeBadge(table)}</span>
                          <span className="see-detail">Abrir mesa →</span>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {opening && (
        <Modal
          title={`Abrir ${opening.name}`}
          subtitle={`${opening.seats} cubiertos disponibles`}
          onClose={() => {
            if (!saving) setOpening(null);
          }}
          footer={
            <>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setOpening(null)}
                disabled={saving}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="button-primary"
                onClick={() => void openTable()}
                disabled={saving}
              >
                {saving ? 'Abriendo…' : 'Abrir mesa'}
              </button>
            </>
          }
        >
          <div className="guest-picker">
            <span className="field-label">¿Cuántas personas se sientan?</span>
            <div className="stepper stepper-lg">
              <button
                type="button"
                onClick={() => setGuestCount((value) => Math.max(1, value - 1))}
                aria-label="Menos personas"
                disabled={guestCount <= 1}
              >
                −
              </button>
              <span aria-live="polite">
                {guestCount} {guestCount === 1 ? 'persona' : 'personas'}
              </span>
              <button
                type="button"
                onClick={() => setGuestCount((value) => Math.min(50, value + 1))}
                aria-label="Más personas"
                disabled={guestCount >= 50}
              >
                +
              </button>
            </div>
            <p className="muted">Podés cambiarlo después desde el pedido.</p>
          </div>
          {openError && (
            <div className="alert alert-error" role="alert">
              <span>{openError}</span>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
