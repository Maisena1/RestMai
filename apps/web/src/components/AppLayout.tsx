import { NavLink, Outlet } from 'react-router-dom';
import {
  ROLE_LABELS,
  canManageCatalog,
  canViewCash,
  canViewDashboard,
  canViewKitchen,
  canViewStock,
} from '@restmai/shared';
import { useAuth } from '../auth/useAuth';
import { Brand } from '../components/Brand';
import {
  BookIcon,
  BoxIcon,
  CashIcon,
  ChartIcon,
  FlameIcon,
  LogoutIcon,
  SlidersIcon,
  TableIcon,
} from '../components/icons';
import { ReadyNotifications } from '../components/ReadyNotifications';
import { OfflineIndicator } from '../components/OfflineIndicator';
import { initials } from '../lib/format';

export function AppLayout() {
  const { user, logout } = useAuth();
  if (!user) return null;

  const isAdmin = canManageCatalog(user.role);
  const isKitchen = canViewKitchen(user.role);
  const isCash = canViewCash(user.role);
  const isStock = canViewStock(user.role);
  const isDashboard = canViewDashboard(user.role);

  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand to="/tables" />
        <nav className="main-nav" aria-label="Navegación principal">
          <NavLink
            to="/tables"
            className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
          >
            <TableIcon size={20} />
            <span>Salón</span>
          </NavLink>
          <NavLink
            to="/menu"
            className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
          >
            <BookIcon size={20} />
            <span>Menú</span>
          </NavLink>
          {isKitchen && (
            <NavLink
              to="/kitchen"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <FlameIcon size={20} />
              <span>Cocina</span>
            </NavLink>
          )}
          {isCash && (
            <NavLink
              to="/cash"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <CashIcon size={20} />
              <span>Caja</span>
            </NavLink>
          )}
          {isStock && (
            <NavLink
              to="/stock"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <BoxIcon size={20} />
              <span>Stock</span>
            </NavLink>
          )}
          {isDashboard && (
            <NavLink
              to="/dashboard"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <ChartIcon size={20} />
              <span>Panel</span>
            </NavLink>
          )}
          {isAdmin && (
            <NavLink
              to="/admin"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <SlidersIcon size={20} />
              <span>Administración</span>
            </NavLink>
          )}
        </nav>
        <div className="session">
          <OfflineIndicator />
          <span className="avatar avatar-sm" aria-hidden="true">
            {initials(user.name)}
          </span>
          <span className="session-meta">
            <span className="session-name">{user.name}</span>
            <span className="session-role">{ROLE_LABELS[user.role]}</span>
          </span>
          <button type="button" className="icon-button" onClick={logout} aria-label="Cerrar sesión">
            <LogoutIcon size={20} />
          </button>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>

      <ReadyNotifications />

      <footer className="app-footer">
        <span>RestMai · Fase 7</span>
        <span className="footer-sep">·</span>
        <span>Hecho para gastronomía argentina</span>
      </footer>
    </div>
  );
}
