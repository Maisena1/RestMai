import { NavLink, Outlet } from 'react-router-dom';
import { ROLE_LABELS, canManageCatalog } from '@restmai/shared';
import { useAuth } from '../auth/useAuth';
import { Brand } from '../components/Brand';
import { BookIcon, LogoutIcon, SlidersIcon, TableIcon } from '../components/icons';
import { initials } from '../lib/format';

export function AppLayout() {
  const { user, logout } = useAuth();
  if (!user) return null;

  const isAdmin = canManageCatalog(user.role);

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

      <footer className="app-footer">
        <span>RestMai · Fase 2</span>
        <span className="footer-sep">·</span>
        <span>Hecho para gastronomía argentina</span>
      </footer>
    </div>
  );
}
