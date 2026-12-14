import { createContext } from 'react';
import type { AuthUser } from '@restmai/shared';

export interface AuthContextValue {
  user: AuthUser | null;
  status: 'loading' | 'ready';
  login: (userId: string, pin: string) => Promise<void>;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
