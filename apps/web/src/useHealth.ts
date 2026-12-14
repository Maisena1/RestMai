import { useCallback, useEffect, useRef, useState } from 'react';
import { healthResponseSchema, type HealthResponse } from '@restmai/shared';

export type ConnectionStatus = 'loading' | 'online' | 'offline';

export interface HealthState {
  status: ConnectionStatus;
  data: HealthResponse | null;
  error: string | null;
  lastCheckedAt: Date | null;
  refresh: () => void;
}

const POLL_INTERVAL_MS = 10_000;

function apiUrl(path: string): string {
  const base = import.meta.env.VITE_API_URL?.replace(/\/$/, '') ?? '';
  return `${base}${path}`;
}

export function useHealth(): HealthState {
  const [status, setStatus] = useState<ConnectionStatus>('loading');
  const [data, setData] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const mounted = useRef(true);

  const check = useCallback(async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch(apiUrl('/health'), {
        signal: controller.signal,
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`La API respondió ${response.status}`);
      }
      const parsed = healthResponseSchema.parse(await response.json());
      if (!mounted.current) return;
      setData(parsed);
      setStatus(parsed.status === 'ok' ? 'online' : 'offline');
      setError(parsed.status === 'ok' ? null : 'La base de datos no responde');
    } catch (err) {
      if (!mounted.current) return;
      setStatus('offline');
      setError(err instanceof Error && err.name !== 'AbortError' ? err.message : 'Sin respuesta');
    } finally {
      window.clearTimeout(timeout);
      if (mounted.current) setLastCheckedAt(new Date());
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void check();
    const interval = window.setInterval(() => void check(), POLL_INTERVAL_MS);
    const onOnline = () => void check();
    const onOffline = () => setStatus('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      mounted.current = false;
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [check]);

  return { status, data, error, lastCheckedAt, refresh: () => void check() };
}
