import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { canManageCatalog } from '@restmai/shared';
import { useAuth } from './auth/useAuth';
import { AppLayout } from './components/AppLayout';
import { Brand } from './components/Brand';
import { AdminPage } from './pages/admin/AdminPage';
import { LoginPage } from './pages/LoginPage';
import { MenuPage } from './pages/MenuPage';
import { NotFoundPage } from './pages/NotFoundPage';

function RequireAuth() {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="splash">
        <Brand to="/login" />
        <span className="spinner" aria-label="Cargando" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <AppLayout />;
}

function RequireAdmin() {
  const { user } = useAuth();
  if (!user || !canManageCatalog(user.role)) {
    return <Navigate to="/menu" replace />;
  }
  return <AdminPage />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Navigate to="/menu" replace />} />
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/admin" element={<RequireAdmin />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
