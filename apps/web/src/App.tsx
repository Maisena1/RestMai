import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import {
  canManageCatalog,
  canViewCash,
  canViewDashboard,
  canViewKitchen,
  canViewStock,
} from '@restmai/shared';
import { useAuth } from './auth/useAuth';
import { AppLayout } from './components/AppLayout';
import { Brand } from './components/Brand';
import { startOfflineSync } from './lib/offline';
import { AdminPage } from './pages/admin/AdminPage';
import { CashPage } from './pages/cash/CashPage';
import { DashboardPage } from './pages/dashboard/DashboardPage';
import { KitchenPage } from './pages/kitchen/KitchenPage';
import { LoginPage } from './pages/LoginPage';
import { MenuPage } from './pages/MenuPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OrderPage } from './pages/orders/OrderPage';
import { StockPage } from './pages/stock/StockPage';
import { TablesPage } from './pages/tables/TablesPage';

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
    return <Navigate to="/tables" replace />;
  }
  return <AdminPage />;
}

function RequireKitchen() {
  const { user } = useAuth();
  if (!user || !canViewKitchen(user.role)) {
    return <Navigate to="/tables" replace />;
  }
  return <KitchenPage />;
}

function RequireCash() {
  const { user } = useAuth();
  if (!user || !canViewCash(user.role)) {
    return <Navigate to="/tables" replace />;
  }
  return <CashPage />;
}

function RequireStock() {
  const { user } = useAuth();
  if (!user || !canViewStock(user.role)) {
    return <Navigate to="/tables" replace />;
  }
  return <StockPage />;
}

function RequireDashboard() {
  const { user } = useAuth();
  if (!user || !canViewDashboard(user.role)) {
    return <Navigate to="/tables" replace />;
  }
  return <DashboardPage />;
}

export function App() {
  // La cola offline vive fuera de las pantallas: se sincroniza al reconectar.
  useEffect(() => startOfflineSync(), []);

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route path="/" element={<Navigate to="/tables" replace />} />
        <Route path="/tables" element={<TablesPage />} />
        <Route path="/orders/:id" element={<OrderPage />} />
        <Route path="/menu" element={<MenuPage />} />
        <Route path="/kitchen" element={<RequireKitchen />} />
        <Route path="/cash" element={<RequireCash />} />
        <Route path="/stock" element={<RequireStock />} />
        <Route path="/dashboard" element={<RequireDashboard />} />
        <Route path="/admin" element={<RequireAdmin />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
