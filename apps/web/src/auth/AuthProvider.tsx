import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AuthUser } from '@restmai/shared';
import { api, getAuthToken, setAuthToken } from '../lib/api';
import { AuthContext, type AuthContextValue } from './AuthContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready'>('loading');

  useEffect(() => {
    let active = true;

    async function restoreSession(): Promise<void> {
      if (!getAuthToken()) {
        if (active) setStatus('ready');
        return;
      }
      try {
        const me = await api.auth.me();
        if (active) setUser(me);
      } catch {
        setAuthToken(null);
      } finally {
        if (active) setStatus('ready');
      }
    }

    void restoreSession();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('restmai:unauthorized', onUnauthorized);
    return () => window.removeEventListener('restmai:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (userId: string, pin: string) => {
    const result = await api.auth.login(userId, pin);
    setAuthToken(result.token);
    setUser(result.user);
  }, []);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, logout }),
    [user, status, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
