import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { canTakeOrders, type RealtimeEvent } from '@restmai/shared';
import { useAuth } from '../auth/useAuth';
import { subscribeRealtime } from '../lib/realtime';
import { CheckIcon, XIcon } from './icons';

type ReadyEvent = Extract<RealtimeEvent, { type: 'ticket.ready' }>;

interface ReadyNotice {
  id: number;
  event: ReadyEvent;
}

let noticeId = 0;

/**
 * Aviso global para el mozo: cuando cocina o barra marca una comanda como
 * lista llega este toast con la mesa y los ítems, sin importar la pantalla.
 */
export function ReadyNotifications() {
  const { user } = useAuth();
  const [notices, setNotices] = useState<ReadyNotice[]>([]);

  useEffect(() => {
    if (!user || !canTakeOrders(user.role)) return;

    const unsubscribe = subscribeRealtime((event) => {
      if (event.type !== 'ticket.ready') return;
      if (window.location.pathname.startsWith('/kitchen')) return;

      const notice: ReadyNotice = { id: (noticeId += 1), event };
      setNotices((current) => [...current.slice(-2), notice]);
      window.setTimeout(() => {
        setNotices((current) => current.filter((item) => item.id !== notice.id));
      }, 12_000);
    });

    return unsubscribe;
  }, [user]);

  if (notices.length === 0) return null;

  return (
    <div className="toast-stack" aria-live="polite" aria-label="Avisos de comandas listas">
      {notices.map(({ id, event }) => (
        <div key={id} className="toast-card">
          <span className="toast-card-icon">
            <CheckIcon size={18} />
          </span>
          <div className="toast-card-body">
            <strong>
              {event.tableName} · Comanda #{event.number} lista
            </strong>
            <span className="toast-card-sub">
              {event.station === 'kitchen' ? 'Cocina' : 'Barra'} avisó que está lista.
            </span>
            <span className="toast-card-items">
              {event.items.map((item) => `${item.quantity}× ${item.name}`).join(' · ')}
            </span>
            <Link className="toast-card-link" to={`/orders/${event.orderId}`}>
              Ver pedido →
            </Link>
          </div>
          <button
            type="button"
            className="toast-card-close"
            onClick={() => setNotices((current) => current.filter((item) => item.id !== id))}
            aria-label="Cerrar aviso"
          >
            <XIcon size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
