import { createContext } from 'react';
import type { LocationSettings, ServiceMode } from '@restmai/shared';

export interface LocationContextValue {
  settings: LocationSettings | null;
  mode: ServiceMode;
  isLite: boolean;
  refresh: () => Promise<void>;
}

export const LocationContext = createContext<LocationContextValue | null>(null);
