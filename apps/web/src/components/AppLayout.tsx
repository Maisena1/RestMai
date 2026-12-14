import { NavLink, Outlet } from 'react-router-dom';
import {
  ROLE_LABELS,
  canManageCatalog,
  canViewCash,
  canViewDashboard,
  canViewKitchen,
  canViewStock,
  hasPermission,
} from '@restmai/shared';
import { useAuth } from '../auth/useAuth';
import { Brand } from '../components/Brand';
import {
  BookIcon,
  BoxIcon,
  CashIcon,
  ChartIcon,
  FlameIcon,
  GearIcon,
  LogoutIcon,
  SlidersIcon,
  TableIcon,
} from '../components/icons';
import { ReadyNotifications } from '../components/ReadyNotifications';
import { OfflineIndicator } from '../components/OfflineIndicator';
import { useLocationSettings } from '../location/useLocationSettings';
import { initials } from '../lib/format';

export function AppLayout() {
  const { user, logout } = useAuth();
  const { isLite } = useLocationSettings();
  if (!user) return null;

  const isAdmin = canManageCatalog(user.role);
  const isKitchen = canViewKitchen(user.role) && !isLite;
  const isCash = canViewCash(user.role);
  const isStock = canViewStock(user.role);
  const isDashboard = canViewDashboard(user.role);
  const canSeeRoom = hasPermission(user.role, 'orders:read');
  const canSeeMenu = hasPermission(user.role, 'menu:read');

  return (
    <div className="app-shell">
      <header className="topbar">
        <Brand to="/" />
        <nav className="main-nav" aria-label="Navegación principal">
          {canSeeRoom && (
            <NavLink
              to="/tables"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <TableIcon size={20} />
              <span>Salón</span>
            </NavLink>
          )}
          {canSeeMenu && (
            <NavLink
              to="/menu"
              className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
            >
              <BookIcon size={20} />
              <span>Menú</span>
            </NavLink>
          )}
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
          <NavLink
            to="/settings"
            className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
          >
            <GearIcon size={20} />
            <span>Configuración</span>
          </NavLink>
        </nav>
        <div className="session">
          <OfflineIndicator />
          <span className="avatar avatar-sm" aria-hidden="true">
            {initials(user.name)}
          </span>
          <span className="session-meta">
            <span className="session-name">{user.name}</span>
            <span className="session-role">
              {ROLE_LABELS[user.role]}
              {isLite ? ' · Lite' : ''}
            </span>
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
        <span>RestMai · Fase 9</span>
        <span className="footer-sep">·</span>
        <span>Hecho para gastronomía argentina</span>
      </footer>
    </div>
  );
}
