import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  canCollectPayments,
  canTakeOrders,
  formatCents,
  type AddOrderItemInput,
  type AreaWithTables,
  type FrequentProduct,
  type MenuCategory,
  type Order,
  type OrderItem,
  type Product,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../auth/useAuth';
import { useLocationSettings } from '../../location/useLocationSettings';
import { formatElapsed, formatTime } from '../../lib/format';
import { subscribeRealtime } from '../../lib/realtime';
import { Modal } from '../../components/Modal';
import { AlertIcon, ChevronLeftIcon, RefreshIcon, SlidersIcon } from '../../components/icons';
import { OrderItemsList } from './OrderItemsList';
import { ProductOrderSheet, ProductPicker } from './ProductPicker';
import { BillPanel } from './BillPanel';

interface SelectedProduct {
  product: Product;
  categoryName: string;
}

interface Notice {
  kind: 'success' | 'error';
  text: string;
}

export function OrderPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isLite } = useLocationSettings();
  const [order, setOrder] = useState<Order | null>(null);
  const [menu, setMenu] = useState<MenuCategory[]>([]);
  const [frequent, setFrequent] = useState<FrequentProduct[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [selected, setSelected] = useState<SelectedProduct | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [areas, setAreas] = useState<AreaWithTables[] | null>(null);
  const [tableActionError, setTableActionError] = useState<string | null>(null);
  const [tableActionBusy, setTableActionBusy] = useState(false);
  const [menuError, setMenuError] = useState(false);
  const [billOpen, setBillOpen] = useState(false);

  const loadOrder = useCallback(
    async (showSpinner: boolean) => {
      if (showSpinner) setStatus('loading');
      try {
        const data = await api.orders.get(id);
        setOrder(data);
        setStatus('ready');
      } catch (error) {
        setErrorMessage(
          error instanceof ApiError
            ? error.message
            : 'No pudimos cargar el pedido. Probá de nuevo.',
        );
        setStatus('error');
      }
    },
    [id],
  );

  useEffect(() => {
    void loadOrder(true);
  }, [loadOrder]);

  // Cuando cocina cambia el estado de una comanda, el pedido se refresca solo.
  useEffect(() => {
    let timer: number | null = null;
    const unsubscribe = subscribeRealtime((event) => {
      if (event.type !== 'order.updated' || event.orderId !== id) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        void loadOrder(false);
      }, 200);
    });
    return () => {
      unsubscribe();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [id, loadOrder]);

  useEffect(() => {
    let active = true;
    async function loadComposerData() {
      try {
        const [menuData, frequentData] = await Promise.all([
          api.menu.list(),
          api.orders.frequentProducts(8),
        ]);
        if (!active) return;
        setMenu(menuData);
        setFrequent(frequentData);
      } catch {
        if (active) setMenuError(true);
      }
    }
    void loadComposerData();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const canWrite = Boolean(user && canTakeOrders(user.role) && order?.status === 'open');

  const pendingItems = useMemo(
    () => (order?.items ?? []).filter((item) => item.status === 'pending'),
    [order],
  );
  const pendingQuantity = pendingItems.reduce((total, item) => total + item.quantity, 0);

  async function addItem(input: AddOrderItemInput) {
    if (!order) return;
    const updated = await api.orders.addItem(order.id, input);
    setOrder(updated);
    setNotice({ kind: 'success', text: `Agregado: ${input.quantity} × producto` });
  }

  async function updateItem(item: OrderItem, patch: { quantity?: number; notes?: string | null }) {
    if (!order) return;
    setBusyItemId(item.id);
    try {
      const updated = await api.orders.updateItem(order.id, item.id, patch);
      setOrder(updated);
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos actualizar el ítem.',
      });
    } finally {
      setBusyItemId(null);
    }
  }

  async function removeItem(item: OrderItem) {
    if (!order) return;
    if (!window.confirm(`¿Quitar "${item.productName}" del pedido?`)) return;
    setBusyItemId(item.id);
    try {
      const updated = await api.orders.removeItem(order.id, item.id);
      setOrder(updated);
      setNotice({ kind: 'success', text: `Quitamos "${item.productName}" del pedido.` });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos quitar el ítem.',
      });
    } finally {
      setBusyItemId(null);
    }
  }

  async function confirmOrder() {
    if (!order) return;
    setSending(true);
    try {
      const updated = await api.orders.confirm(order.id);
      setOrder(updated);
      setNotice({
        kind: 'success',
        text: isLite ? 'Pedido confirmado en la mesa.' : 'Comanda enviada a cocina y barra.',
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos confirmar el pedido.',
      });
    } finally {
      setSending(false);
    }
  }

  async function ensureAreas(): Promise<void> {
    if (areas) return;
    try {
      setAreas(await api.tables.list());
    } catch {
      setTableActionError('No pudimos cargar las mesas. Cerrá y probá de nuevo.');
    }
  }

  async function moveTo(tableId: string) {
    if (!order) return;
    setTableActionBusy(true);
    setTableActionError(null);
    try {
      const updated = await api.orders.move(order.id, tableId);
      setOrder(updated);
      setMoveOpen(false);
      setNotice({ kind: 'success', text: `Pedido movido a ${updated.tableName}.` });
    } catch (error) {
      setTableActionError(
        error instanceof ApiError ? error.message : 'No pudimos mover el pedido.',
      );
    } finally {
      setTableActionBusy(false);
    }
  }

  async function mergeFrom(sourceOrderId: string, sourceTableName: string) {
    if (!order) return;
    setTableActionBusy(true);
    setTableActionError(null);
    try {
      const updated = await api.orders.merge(order.id, sourceOrderId);
      setOrder(updated);
      setMergeOpen(false);
      setNotice({ kind: 'success', text: `Unimos ${sourceTableName} a ${updated.tableName}.` });
    } catch (error) {
      setTableActionError(
        error instanceof ApiError ? error.message : 'No pudimos unir los pedidos.',
      );
    } finally {
      setTableActionBusy(false);
    }
  }

  async function cancelOrder() {
    if (!order) return;
    setTableActionBusy(true);
    try {
      await api.orders.cancel(order.id);
      navigate('/tables', { replace: true });
    } catch (error) {
      setTableActionError(
        error instanceof ApiError ? error.message : 'No pudimos liberar la mesa.',
      );
    } finally {
      setTableActionBusy(false);
    }
  }

  async function askForBill() {
    if (!order) return;
    setTableActionBusy(true);
    try {
      const updated = await api.orders.requestBill(order.id);
      setOrder(updated);
      setNotice({ kind: 'success', text: 'La mesa quedó marcada como "pidió la cuenta".' });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos pedir la cuenta.',
      });
    } finally {
      setTableActionBusy(false);
    }
  }

  if (status === 'loading') {
    return (
      <div className="page">
        <div className="panel admin-loading">
          <span className="spinner" />
          <p>Cargando el pedido…</p>
        </div>
      </div>
    );
  }

  if (status === 'error' || !order) {
    return (
      <div className="page">
        <div className="empty-state">
          <h2>No pudimos cargar el pedido</h2>
          <p>{errorMessage}</p>
          <div className="form-actions">
            <Link className="button-secondary" to="/tables">
              Volver al salón
            </Link>
            <button type="button" className="button-primary" onClick={() => void loadOrder(true)}>
              <RefreshIcon size={18} /> Reintentar
            </button>
          </div>
        </div>
      </div>
    );
  }

  const freeTables = (areas ?? [])
    .flatMap((area) => area.tables)
    .filter((table) => table.status === 'free' && table.id !== order.tableId);

  const occupiedTables = (areas ?? [])
    .flatMap((area) => area.tables)
    .filter((table) => table.openOrder && table.openOrder.id !== order.id);

  const composer = (
    <ProductPicker
      menu={menu}
      frequent={frequent}
      onPick={(product, categoryName) => setSelected({ product, categoryName })}
    />
  );

  return (
    <div className="page order-page">
      <div className="order-topbar">
        <Link className="link-button" to="/tables">
          <ChevronLeftIcon size={18} /> Salón
        </Link>
        <div className="order-topbar-actions">
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void loadOrder(false)}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
          {order.status === 'open' && canCollectPayments(user?.role ?? 'waiter') && (
            <button
              type="button"
              className="button-primary button-compact"
              onClick={() => setBillOpen(true)}
            >
              Cobrar
            </button>
          )}
          {canWrite && (
            <>
              {!isLite && (
                <button
                  type="button"
                  className="button-secondary button-compact"
                  onClick={() => void askForBill()}
                  disabled={tableActionBusy}
                >
                  Pedir cuenta
                </button>
              )}
              <button
                type="button"
                className="button-secondary button-compact"
                onClick={() => {
                  setTableActionError(null);
                  void ensureAreas();
                  setMoveOpen(true);
                }}
              >
                Mover mesa
              </button>
              {!isLite && (
                <button
                  type="button"
                  className="button-secondary button-compact"
                  onClick={() => {
                    setTableActionError(null);
                    void ensureAreas();
                    setMergeOpen(true);
                  }}
                >
                  Unir mesa
                </button>
              )}
              <button
                type="button"
                className="button-secondary button-compact is-danger"
                onClick={() => {
                  setTableActionError(null);
                  setCancelOpen(true);
                }}
              >
                Liberar mesa
              </button>
            </>
          )}
        </div>
      </div>

      <header className="order-head">
        <div>
          <p className="eyebrow">Pedido abierto</p>
          <h1>{order.tableName}</h1>
          <p className="page-lead">
            {order.guestCount} {order.guestCount === 1 ? 'persona' : 'personas'} · Abierto{' '}
            {formatTime(order.openedAt)}
            {order.openedByName ? ` por ${order.openedByName}` : ''} ·{' '}
            {formatElapsed(order.openedAt).toLowerCase()}
          </p>
        </div>
        <div className="head-badges">
          <span className="status-chip">
            <SlidersIcon size={15} /> {order.itemCount} {order.itemCount === 1 ? 'ítem' : 'ítems'}
          </span>
          <span className="status-chip status-chip-live">
            <span className="status-dot" aria-hidden="true" /> {formatCents(order.totalCents)}
          </span>
        </div>
      </header>

      {order.status !== 'open' && (
        <div className="notice notice-warning">
          Este pedido está {order.status === 'cancelled' ? 'cancelado' : 'cerrado'}. Solo se puede
          consultar.
        </div>
      )}

      {isLite && order.status === 'open' && (
        <div className="notice notice-info">
          Modo Lite: no hay comandas. “Confirmar pedido” deja los ítems servidos en la mesa.
        </div>
      )}

      {!canTakeOrders(user?.role ?? 'waiter') && order.status === 'open' && (
        <div className="notice notice-info">
          Tu rol puede consultar pedidos pero no modificarlos.
        </div>
      )}

      <div className="order-layout">
        <section className="panel order-panel" aria-label="Detalle del pedido">
          <OrderItemsList
            pendingItems={pendingItems}
            tickets={isLite ? [] : order.tickets}
            lite={isLite}
            liteItems={isLite ? order.items : undefined}
            canEdit={canWrite}
            busyItemId={busyItemId}
            onQuantityChange={(item, quantity) => void updateItem(item, { quantity })}
            onRemove={(item) => void removeItem(item)}
            onNoteChange={(item, notes) => void updateItem(item, { notes })}
          />

          <div className="order-send-bar">
            <div className="order-send-total">
              <span>Total del pedido</span>
              <strong>{formatCents(order.totalCents)}</strong>
            </div>
            {canWrite && (
              <div className="order-send-actions">
                <button
                  type="button"
                  className="button-secondary mobile-composer-button"
                  onClick={() => setComposerOpen(true)}
                  disabled={menuError || menu.length === 0}
                >
                  + Agregar producto
                </button>
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => void confirmOrder()}
                  disabled={sending || pendingQuantity === 0}
                >
                  {sending
                    ? 'Confirmando…'
                    : pendingQuantity === 0
                      ? 'Sin ítems nuevos'
                      : `Confirmar pedido (${pendingQuantity})`}
                </button>
              </div>
            )}
          </div>
        </section>

        {canWrite && (
          <section className="panel composer-panel" aria-label="Agregar productos">
            <div className="composer-panel-head">
              <div>
                <p className="eyebrow">Comandero</p>
                <h2>Agregar productos</h2>
              </div>
            </div>
            {menuError ? (
              <div className="alert alert-error">
                <AlertIcon size={18} />
                <span>No pudimos cargar el menú.</span>
                <button
                  type="button"
                  className="button-small"
                  onClick={() => window.location.reload()}
                >
                  Reintentar
                </button>
              </div>
            ) : menu.length === 0 ? (
              <div className="admin-loading">
                <span className="spinner" />
                <p>Cargando menú…</p>
              </div>
            ) : (
              composer
            )}
          </section>
        )}
      </div>

      {notice && (
        <div
          className={`toast ${notice.kind === 'success' ? 'toast-success' : 'toast-error'}`}
          role="status"
        >
          {notice.kind === 'success' ? <span>✓</span> : <AlertIcon size={18} />}
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}

      {selected && (
        <ProductOrderSheet
          product={selected.product}
          categoryName={selected.categoryName}
          onClose={() => setSelected(null)}
          onAdd={addItem}
        />
      )}

      {composerOpen && (
        <Modal
          title="Agregar productos"
          subtitle={order.tableName}
          wide
          onClose={() => setComposerOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setComposerOpen(false)}
              >
                Cerrar
              </button>
              <button
                type="button"
                className="button-primary"
                disabled={sending || pendingQuantity === 0}
                onClick={() => {
                  setComposerOpen(false);
                  void confirmOrder();
                }}
              >
                {sending
                  ? 'Confirmando…'
                  : pendingQuantity === 0
                    ? 'Sin ítems nuevos'
                    : `Confirmar pedido (${pendingQuantity})`}
              </button>
            </>
          }
        >
          {composer}
        </Modal>
      )}

      {moveOpen && (
        <Modal
          title="Mover pedido"
          subtitle="Elegí una mesa libre"
          onClose={() => {
            if (!tableActionBusy) setMoveOpen(false);
          }}
          footer={
            <button
              type="button"
              className="button-secondary"
              onClick={() => setMoveOpen(false)}
              disabled={tableActionBusy}
            >
              Cancelar
            </button>
          }
        >
          {tableActionError && (
            <div className="alert alert-error">
              <span>{tableActionError}</span>
            </div>
          )}
          {areas === null ? (
            <div className="admin-loading">
              <span className="spinner" />
            </div>
          ) : freeTables.length === 0 ? (
            <p className="muted">No hay mesas libres en este momento.</p>
          ) : (
            <div className="table-pick-grid">
              {freeTables.map((table) => (
                <button
                  key={table.id}
                  type="button"
                  className="table-pick"
                  onClick={() => void moveTo(table.id)}
                  disabled={tableActionBusy}
                >
                  <strong>{table.name}</strong>
                  <span>{table.seats} cubiertos</span>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {mergeOpen && (
        <Modal
          title="Unir otra mesa"
          subtitle={`Los ítems se suman a ${order.tableName} y la mesa de origen queda libre`}
          onClose={() => {
            if (!tableActionBusy) setMergeOpen(false);
          }}
          footer={
            <button
              type="button"
              className="button-secondary"
              onClick={() => setMergeOpen(false)}
              disabled={tableActionBusy}
            >
              Cancelar
            </button>
          }
        >
          {tableActionError && (
            <div className="alert alert-error">
              <span>{tableActionError}</span>
            </div>
          )}
          {areas === null ? (
            <div className="admin-loading">
              <span className="spinner" />
            </div>
          ) : occupiedTables.length === 0 ? (
            <p className="muted">No hay otras mesas con pedido abierto.</p>
          ) : (
            <div className="table-pick-grid">
              {occupiedTables.map((table) => (
                <button
                  key={table.id}
                  type="button"
                  className="table-pick"
                  onClick={() => void mergeFrom(table.openOrder!.id, table.name)}
                  disabled={tableActionBusy}
                >
                  <strong>{table.name}</strong>
                  <span>
                    {table.openOrder?.itemCount} ítems ·{' '}
                    {formatCents(table.openOrder?.totalCents ?? 0)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {cancelOpen && (
        <Modal
          title="Liberar mesa"
          subtitle="Se cancela el pedido completo y la mesa vuelve a estar libre"
          onClose={() => {
            if (!tableActionBusy) setCancelOpen(false);
          }}
          footer={
            <>
              <button
                type="button"
                className="button-secondary"
                onClick={() => setCancelOpen(false)}
                disabled={tableActionBusy}
              >
                Volver
              </button>
              <button
                type="button"
                className="button-primary is-danger"
                onClick={() => void cancelOrder()}
                disabled={tableActionBusy}
              >
                {tableActionBusy ? 'Cancelando…' : 'Sí, liberar mesa'}
              </button>
            </>
          }
        >
          {tableActionError && (
            <div className="alert alert-error">
              <span>{tableActionError}</span>
            </div>
          )}
          <p>
            Vas a cancelar el pedido de <strong>{order.tableName}</strong> con{' '}
            {formatCents(order.totalCents)} en {order.itemCount} ítems. No se puede deshacer.
          </p>
        </Modal>
      )}
      {billOpen && (
        <Modal
          title="Cobrar mesa"
          subtitle={`${order.tableName} · ${formatCents(order.totalCents)}`}
          wide
          onClose={() => setBillOpen(false)}
        >
          <BillPanel
            order={order}
            lite={isLite}
            canCollect={canCollectPayments(user?.role ?? 'waiter')}
            onClose={() => setBillOpen(false)}
            onChanged={() => void loadOrder(false)}
          />
        </Modal>
      )}
    </div>
  );
}
