import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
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
  MenuIcon,
  SlidersIcon,
  TableIcon,
  XIcon,
} from '../components/icons';
import { ReadyNotifications } from '../components/ReadyNotifications';
import { OfflineIndicator } from '../components/OfflineIndicator';
import { useLocationSettings } from '../location/useLocationSettings';
import { initials } from '../lib/format';

export function AppLayout() {
  const { user, logout } = useAuth();
  const { isLite } = useLocationSettings();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  // Al navegar se cierra el menú lateral.
  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [navOpen]);

  if (!user) return null;

  const isAdmin = canManageCatalog(user.role);
  const isKitchen = canViewKitchen(user.role) && !isLite;
  const isCash = canViewCash(user.role);
  const isStock = canViewStock(user.role);
  const isDashboard = canViewDashboard(user.role);
  const canSeeRoom = hasPermission(user.role, 'orders:read');
  const canSeeMenu = hasPermission(user.role, 'menu:read');

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `nav-link ${isActive ? 'is-active' : ''}`;

  return (
    <div className="app-shell">
      <header className="topbar">
        <button
          type="button"
          className="icon-button burger-button"
          aria-label={navOpen ? 'Cerrar menú' : 'Abrir menú'}
          aria-expanded={navOpen}
          aria-controls="main-nav"
          onClick={() => setNavOpen((value) => !value)}
        >
          {navOpen ? <XIcon size={22} /> : <MenuIcon size={22} />}
        </button>
        <Brand to="/" />
        <div className="topbar-right">
          <OfflineIndicator />
          <span className="avatar avatar-sm" aria-hidden="true">
            {initials(user.name)}
          </span>
        </div>
      </header>

      {navOpen && (
        <div className="nav-backdrop" role="presentation" onClick={() => setNavOpen(false)} />
      )}

      <aside
        id="main-nav"
        className={`side-nav ${navOpen ? 'is-open' : ''}`}
        aria-label="Navegación principal"
        aria-hidden={!navOpen}
      >
        <div className="side-nav-head">
          <Brand to="/" />
          <button
            type="button"
            className="icon-button"
            onClick={() => setNavOpen(false)}
            aria-label="Cerrar menú"
          >
            <XIcon size={20} />
          </button>
        </div>

        <nav className="side-nav-links">
          {canSeeRoom && (
            <NavLink to="/tables" className={linkClass}>
              <TableIcon size={20} />
              <span>Salón</span>
            </NavLink>
          )}
          {canSeeMenu && (
            <NavLink to="/menu" className={linkClass}>
              <BookIcon size={20} />
              <span>Menú</span>
            </NavLink>
          )}
          {isKitchen && (
            <NavLink to="/kitchen" className={linkClass}>
              <FlameIcon size={20} />
              <span>Cocina</span>
            </NavLink>
          )}
          {isCash && (
            <NavLink to="/cash" className={linkClass}>
              <CashIcon size={20} />
              <span>Caja</span>
            </NavLink>
          )}
          {isStock && (
            <NavLink to="/stock" className={linkClass}>
              <BoxIcon size={20} />
              <span>Stock</span>
            </NavLink>
          )}
          {isDashboard && (
            <NavLink to="/dashboard" className={linkClass}>
              <ChartIcon size={20} />
              <span>Panel</span>
            </NavLink>
          )}
          {isAdmin && (
            <NavLink to="/admin" className={linkClass}>
              <SlidersIcon size={20} />
              <span>Administración</span>
            </NavLink>
          )}
          <NavLink to="/settings" className={linkClass}>
            <GearIcon size={20} />
            <span>Configuración</span>
          </NavLink>
        </nav>

        <div className="side-nav-foot">
          <div className="session-meta">
            <span className="session-name">{user.name}</span>
            <span className="session-role">
              {ROLE_LABELS[user.role]}
              {isLite ? ' · Lite' : ''}
            </span>
          </div>
          <button type="button" className="button-secondary" onClick={logout}>
            <LogoutIcon size={18} /> Cerrar sesión
          </button>
        </div>
      </aside>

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
