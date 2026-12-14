import type { RealtimeEvent } from '@restmai/shared';

export type RealtimeStatus = 'connecting' | 'open' | 'closed';

type EventHandler = (event: RealtimeEvent) => void;
type StatusHandler = (status: RealtimeStatus) => void;

const eventHandlers = new Set<EventHandler>();
const statusHandlers = new Set<StatusHandler>();

let socket: WebSocket | null = null;
let token: string | null = null;
let reconnectTimer: number | null = null;
let attempts = 0;
let status: RealtimeStatus = 'closed';

function setStatus(next: RealtimeStatus): void {
  if (status === next) return;
  status = next;
  for (const handler of statusHandlers) handler(status);
}

function socketUrl(authToken: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(authToken)}`;
}

function scheduleReconnect(): void {
  if (!token || reconnectTimer !== null) return;
  const delay = Math.min(1000 * 2 ** attempts, 15_000);
  attempts += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

function connect(): void {
  if (!token) return;
  if (
    socket &&
    (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  setStatus('connecting');
  const current = new WebSocket(socketUrl(token));
  socket = current;

  current.onopen = () => {
    attempts = 0;
    setStatus('open');
  };

  current.onmessage = (message) => {
    if (typeof message.data !== 'string') return;
    try {
      const event = JSON.parse(message.data) as RealtimeEvent;
      if (!event || typeof event.type !== 'string') return;
      for (const handler of eventHandlers) handler(event);
    } catch {
      // Un mensaje corrupto no debe cortar el canal.
    }
  };

  current.onclose = () => {
    if (socket === current) socket = null;
    setStatus('closed');
    scheduleReconnect();
  };

  current.onerror = () => {
    current.close();
  };
}

/** Abre (o reutiliza) el canal de tiempo real del usuario logueado. */
export function startRealtime(authToken: string): void {
  if (token === authToken && socket) return;
  stopRealtime();
  token = authToken;
  attempts = 0;
  connect();
}

export function stopRealtime(): void {
  token = null;
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    const current = socket;
    socket = null;
    current.close();
  }
  attempts = 0;
  setStatus('closed');
}

export function subscribeRealtime(handler: EventHandler): () => void {
  eventHandlers.add(handler);
  return () => {
    eventHandlers.delete(handler);
  };
}

export function subscribeRealtimeStatus(handler: StatusHandler): () => void {
  statusHandlers.add(handler);
  handler(status);
  return () => {
    statusHandlers.delete(handler);
  };
}

export function getRealtimeStatus(): RealtimeStatus {
  return status;
}
