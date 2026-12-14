import { describe, expect, it } from 'vitest';
import { RealtimeHub, type RealtimeSocket } from '../src/realtime/hub';

interface FakeSocket extends RealtimeSocket {
  received: string[];
  readyState: number;
}

function fakeSocket(readyState = 1): FakeSocket {
  const socket: FakeSocket = {
    readyState,
    received: [],
    send(data: string) {
      socket.received.push(data);
    },
  };
  return socket;
}

describe('RealtimeHub', () => {
  it('solo entrega eventos al tenant del cliente', () => {
    const hub = new RealtimeHub();
    const first = fakeSocket();
    const second = fakeSocket();
    hub.add({ socket: first, tenantId: 'tenant-a', userId: 'u1' });
    hub.add({ socket: second, tenantId: 'tenant-b', userId: 'u2' });

    hub.broadcast('tenant-a', { type: 'tables.updated', at: '2026-01-01T00:00:00.000Z' });

    expect(first.received).toHaveLength(1);
    expect(second.received).toHaveLength(0);
    expect(JSON.parse(first.received[0]!)).toMatchObject({ type: 'tables.updated' });
  });

  it('ignora sockets cerrados y clientes que fallan', () => {
    const hub = new RealtimeHub();
    const closed = fakeSocket(3);
    const broken = fakeSocket();
    broken.send = () => {
      throw new Error('socket roto');
    };
    const healthy = fakeSocket();
    hub.add({ socket: closed, tenantId: 't', userId: 'u1' });
    hub.add({ socket: broken, tenantId: 't', userId: 'u2' });
    hub.add({ socket: healthy, tenantId: 't', userId: 'u3' });

    expect(() =>
      hub.broadcast('t', { type: 'kitchen.updated', at: '2026-01-01T00:00:00.000Z' }),
    ).not.toThrow();

    expect(closed.received).toHaveLength(0);
    expect(healthy.received).toHaveLength(1);
    expect(hub.count('t')).toBe(2);
  });
});
