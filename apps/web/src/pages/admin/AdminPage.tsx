import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  formatCents,
  type AreaWithTables,
  type Category,
  type ModifierGroup,
  type Product,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { AlertIcon, RefreshIcon, SlidersIcon } from '../../components/icons';
import { CategoriesTab } from './CategoriesTab';
import { ModifierGroupsTab } from './ModifierGroupsTab';
import { ProductsTab } from './ProductsTab';
import { TablesAdminTab } from './TablesAdminTab';

export interface CatalogData {
  categories: Category[];
  products: Product[];
  groups: ModifierGroup[];
  areas: AreaWithTables[];
}

export interface AdminNotification {
  kind: 'success' | 'error';
  text: string;
}

export type Notify = (notification: AdminNotification) => void;

type TabId = 'products' | 'categories' | 'groups' | 'salon';

const ADMIN_TABS: readonly TabId[] = ['products', 'categories', 'groups', 'salon'];

export function AdminPage() {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const [data, setData] = useState<CatalogData | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [tab, setTab] = useState<TabId>(() =>
    initialTab && ADMIN_TABS.includes(initialTab as TabId) ? (initialTab as TabId) : 'products',
  );
  const [notification, setNotification] = useState<AdminNotification | null>(null);

  const load = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setStatus('loading');
    try {
      const [categories, products, groups, areas] = await Promise.all([
        api.categories.list(),
        api.products.list(),
        api.modifierGroups.list(),
        api.tables.list(),
      ]);
      setData({ categories, products, groups, areas });
      setStatus('ready');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiError
          ? error.message
          : 'No pudimos cargar el catálogo. Revisá la conexión.',
      );
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  useEffect(() => {
    if (!notification) return;
    const timeout = window.setTimeout(() => setNotification(null), 4000);
    return () => window.clearTimeout(timeout);
  }, [notification]);

  const notify: Notify = useCallback((value) => setNotification(value), []);
  const refresh = useCallback(() => load(false), [load]);

  const tabs: Array<{ id: TabId; label: string; count: number }> = [
    { id: 'products', label: 'Productos', count: data?.products.length ?? 0 },
    { id: 'categories', label: 'Categorías', count: data?.categories.length ?? 0 },
    { id: 'groups', label: 'Modificadores', count: data?.groups.length ?? 0 },
    {
      id: 'salon',
      label: 'Salón',
      count: data?.areas.reduce((total, area) => total + area.tables.length, 0) ?? 0,
    },
  ];

  return (
    <div className="page admin-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Administración</p>
          <h1>Tu local, como lo querés.</h1>
          <p className="page-lead">
            Creá categorías, productos y opciones, y organizá las áreas y mesas del salón. Todo lo
            que guardes aparece al instante en el menú y en el salón del mozo.
          </p>
        </div>
        <div className="head-badges">
          <span className="status-chip">
            <SlidersIcon size={15} /> Catálogo
          </span>
          <button
            type="button"
            className="button-secondary button-compact"
            onClick={() => void refresh()}
          >
            <RefreshIcon size={16} /> Actualizar
          </button>
        </div>
      </header>

      {notification && (
        <div
          className={`toast ${notification.kind === 'success' ? 'toast-success' : 'toast-error'}`}
          role="status"
        >
          {notification.kind === 'success' ? <span>✓</span> : <AlertIcon size={18} />}
          <span>{notification.text}</span>
          <button type="button" onClick={() => setNotification(null)} aria-label="Cerrar aviso">
            ×
          </button>
        </div>
      )}

      <div className="admin-tabs" role="tablist" aria-label="Secciones de administración">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`admin-tab ${tab === item.id ? 'is-active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            <span className="admin-tab-count">{item.count}</span>
          </button>
        ))}
      </div>

      {status === 'loading' && (
        <div className="panel admin-loading" aria-busy="true">
          <span className="spinner" />
          <p>Cargando catálogo…</p>
        </div>
      )}

      {status === 'error' && (
        <div className="panel empty-state">
          <h2>No pudimos cargar el catálogo</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void load(true)}>
            <RefreshIcon size={18} /> Reintentar
          </button>
        </div>
      )}

      {status === 'ready' && data && (
        <>
          {tab === 'products' && <ProductsTab data={data} onChanged={refresh} onNotify={notify} />}
          {tab === 'categories' && (
            <CategoriesTab
              categories={data.categories}
              products={data.products}
              onChanged={refresh}
              onNotify={notify}
            />
          )}
          {tab === 'groups' && (
            <ModifierGroupsTab
              groups={data.groups}
              products={data.products}
              onChanged={refresh}
              onNotify={notify}
            />
          )}
          {tab === 'salon' && (
            <TablesAdminTab areas={data.areas} onChanged={refresh} onNotify={notify} />
          )}
          <p className="admin-footnote">
            Los precios se guardan en centavos: {formatCents(1590000)} se muestra como $ 15.900,00.
          </p>
        </>
      )}
    </div>
  );
}
