import { useState } from 'react';
import { formatCents, type OrderItem, type Ticket } from '@restmai/shared';
import { formatTime } from '../../lib/format';
import { PlusIcon, TrashIcon } from '../../components/icons';

const ITEM_STATUS_LABELS: Record<OrderItem['status'], string> = {
  pending: 'Sin enviar',
  new: 'Enviada',
  preparing: 'En preparación',
  ready: 'Lista',
  delivered: 'Entregada',
  cancelled: 'Cancelada',
};

interface OrderItemsListProps {
  pendingItems: OrderItem[];
  tickets: Ticket[];
  canEdit: boolean;
  busyItemId: string | null;
  /** Modo Lite: sin comandas ni estaciones, todo queda en la mesa. */
  lite?: boolean;
  /** Todos los ítems del pedido para el modo Lite (incluye los confirmados). */
  liteItems?: OrderItem[];
  onQuantityChange: (item: OrderItem, quantity: number) => void;
  onRemove: (item: OrderItem) => void;
  onNoteChange: (item: OrderItem, notes: string | null) => void;
}

function PendingItemRow({
  item,
  canEdit,
  busy,
  onQuantityChange,
  onRemove,
  onNoteChange,
}: {
  item: OrderItem;
  canEdit: boolean;
  busy: boolean;
  onQuantityChange: (item: OrderItem, quantity: number) => void;
  onRemove: (item: OrderItem) => void;
  onNoteChange: (item: OrderItem, notes: string | null) => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(item.notes ?? '');

  function saveNote() {
    const trimmed = note.trim();
    onNoteChange(item, trimmed ? trimmed : null);
    setNoteOpen(false);
  }

  return (
    <li className="order-item is-pending">
      <div className="order-item-main">
        <div className="order-item-title">
          <span className="qty-badge">{item.quantity}×</span>
          <strong>{item.productName}</strong>
          <span className="order-item-total">{formatCents(item.totalCents)}</span>
        </div>
        {item.modifiers.length > 0 && (
          <ul className="order-item-modifiers">
            {item.modifiers.map((modifier) => (
              <li key={modifier.id}>
                {modifier.name}
                {modifier.priceCents > 0 && <span> + {formatCents(modifier.priceCents)}</span>}
              </li>
            ))}
          </ul>
        )}
        {item.notes && !noteOpen && <p className="order-item-note">Nota: {item.notes}</p>}

        {noteOpen ? (
          <div className="note-editor">
            <input
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              placeholder="Ej.: sin sal, bien cocido…"
              autoFocus
              onKeyDown={(event) => {
                if (event.key === 'Enter') saveNote();
                if (event.key === 'Escape') setNoteOpen(false);
              }}
            />
            <button type="button" className="button-small" onClick={saveNote}>
              Guardar
            </button>
          </div>
        ) : null}
      </div>

      {canEdit && (
        <div className="order-item-actions">
          <div className="stepper stepper-sm">
            <button
              type="button"
              onClick={() => onQuantityChange(item, item.quantity - 1)}
              disabled={busy || item.quantity <= 1}
              aria-label={`Restar uno de ${item.productName}`}
            >
              −
            </button>
            <span>{item.quantity}</span>
            <button
              type="button"
              onClick={() => onQuantityChange(item, item.quantity + 1)}
              disabled={busy || item.quantity >= 99}
              aria-label={`Sumar uno de ${item.productName}`}
            >
              <PlusIcon size={15} />
            </button>
          </div>
          <button
            type="button"
            className="icon-button icon-button-danger icon-button-sm"
            onClick={() => onRemove(item)}
            disabled={busy}
            aria-label={`Quitar ${item.productName}`}
            title="Quitar ítem"
          >
            <TrashIcon size={17} />
          </button>
          {!noteOpen && (
            <button type="button" className="link-button" onClick={() => setNoteOpen(true)}>
              {item.notes ? 'Editar nota' : 'Nota'}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function TicketBlock({ ticket }: { ticket: Ticket }) {
  return (
    <div className="ticket-block">
      <div className="ticket-head">
        <span className={`station-pill station-${ticket.station}`}>
          {ticket.station === 'kitchen' ? 'Cocina' : 'Barra'}
        </span>
        <span className="ticket-number">Comanda #{ticket.number}</span>
        <span className="ticket-time">
          {formatTime(ticket.sentAt)}
          {ticket.sentByName ? ` · ${ticket.sentByName}` : ''}
        </span>
      </div>
      <ul className="ticket-items">
        {ticket.items.map((item) => (
          <li key={item.id}>
            <div className="order-item-title">
              <span className="qty-badge">{item.quantity}×</span>
              <strong>{item.productName}</strong>
              <span className={`item-state item-state-${item.status}`}>
                {ITEM_STATUS_LABELS[item.status]}
              </span>
            </div>
            {item.modifiers.length > 0 && (
              <ul className="order-item-modifiers">
                {item.modifiers.map((modifier) => (
                  <li key={modifier.id}>
                    {modifier.name}
                    {modifier.priceCents > 0 && <span> + {formatCents(modifier.priceCents)}</span>}
                  </li>
                ))}
              </ul>
            )}
            {item.notes && <p className="order-item-note">Nota: {item.notes}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OrderItemsList({
  pendingItems,
  tickets,
  canEdit,
  busyItemId,
  lite = false,
  liteItems,
  onQuantityChange,
  onRemove,
  onNoteChange,
}: OrderItemsListProps) {
  const visibleTickets = lite
    ? []
    : tickets.filter((ticket) => ticket.status !== 'cancelled' && ticket.items.length > 0);
  const servedLiteItems = lite
    ? (liteItems ?? []).filter((item) => item.status !== 'pending' && item.status !== 'cancelled')
    : [];

  if (pendingItems.length === 0 && visibleTickets.length === 0 && servedLiteItems.length === 0) {
    return (
      <div className="order-empty">
        <p>Todavía no hay ítems en este pedido.</p>
        <span>Elegí productos del menú para empezar a cargar la comanda.</span>
      </div>
    );
  }

  return (
    <div className="order-items">
      {pendingItems.length > 0 && (
        <section className="order-group" aria-labelledby="pending-title">
          <div className="order-group-head">
            <h2 id="pending-title">{lite ? 'Para confirmar' : 'Para enviar'}</h2>
            <span className="section-count">{pendingItems.length}</span>
          </div>
          <ul className="order-list">
            {pendingItems.map((item) => (
              <PendingItemRow
                key={item.id}
                item={item}
                canEdit={canEdit}
                busy={busyItemId === item.id}
                onQuantityChange={onQuantityChange}
                onRemove={onRemove}
                onNoteChange={onNoteChange}
              />
            ))}
          </ul>
        </section>
      )}

      {servedLiteItems.length > 0 && (
        <section className="order-group" aria-labelledby="served-title">
          <div className="order-group-head">
            <h2 id="served-title">En la mesa</h2>
            <span className="section-count">{servedLiteItems.length}</span>
          </div>
          <ul className="order-list">
            {servedLiteItems.map((item) => (
              <li key={item.id} className="order-item is-served">
                <div className="order-item-main">
                  <div className="order-item-title">
                    <span className="qty-badge">{item.quantity}×</span>
                    <strong>{item.productName}</strong>
                    <span className="item-state item-state-delivered">Confirmado</span>
                    <span className="order-item-total">{formatCents(item.totalCents)}</span>
                  </div>
                  {item.modifiers.length > 0 && (
                    <ul className="order-item-modifiers">
                      {item.modifiers.map((modifier) => (
                        <li key={modifier.id}>
                          {modifier.name}
                          {modifier.priceCents > 0 && (
                            <span> + {formatCents(modifier.priceCents)}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {item.notes && <p className="order-item-note">Nota: {item.notes}</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {visibleTickets.length > 0 && (
        <section className="order-group" aria-labelledby="sent-title">
          <div className="order-group-head">
            <h2 id="sent-title">Enviado a cocina y barra</h2>
            <span className="section-count">{visibleTickets.length}</span>
          </div>
          <div className="ticket-list">
            {visibleTickets.map((ticket) => (
              <TicketBlock key={ticket.id} ticket={ticket} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
