import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { LocationSettings } from '@restmai/shared';
import { api } from '../lib/api';
import { useAuth } from '../auth/useAuth';
import { LocationContext, type LocationContextValue } from './LocationContext';

/**
 * Ajustes del local (modo Completo/Lite, objetivo de cocina) disponibles para
 * toda la app. Se cargan al iniciar sesión y se pueden refrescar tras cambiarlos.
 */
export function LocationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [settings, setSettings] = useState<LocationSettings | null>(null);

  const refresh = useCallback(async () => {
    if (!user) {
      setSettings(null);
      return;
    }
    try {
      setSettings(await api.settings.get());
    } catch {
      // Si falla, la app sigue en modo Completo por defecto.
    }
  }, [user]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo<LocationContextValue>(
    () => ({
      settings,
      mode: settings?.serviceMode ?? 'full',
      isLite: settings?.serviceMode === 'lite',
      refresh,
    }),
    [settings, refresh],
  );

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>;
}
