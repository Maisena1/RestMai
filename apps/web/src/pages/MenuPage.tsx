import { useEffect, useMemo, useState } from 'react';
import { formatCents, type MenuCategory, type Product } from '@restmai/shared';
import { ApiError, api } from '../lib/api';
import { CupIcon, FlameIcon, RefreshIcon, SearchIcon, XIcon } from '../components/icons';

interface SelectedProduct {
  product: Product;
  categoryName: string;
}

export function MenuPage() {
  const [menu, setMenu] = useState<MenuCategory[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string>('all');
  const [selected, setSelected] = useState<SelectedProduct | null>(null);

  async function loadMenu() {
    setState('loading');
    try {
      const data = await api.menu.list();
      setMenu(data);
      setState('ready');
    } catch (error) {
      setErrorMessage(
        error instanceof ApiError ? error.message : 'No pudimos cargar el menú. Probá de nuevo.',
      );
      setState('error');
    }
  }

  useEffect(() => {
    void loadMenu();
  }, []);

  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('no-scroll');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('no-scroll');
    };
  }, [selected]);

  const totals = useMemo(() => {
    const products = menu.flatMap((category) => category.products);
    return { products: products.length, categories: menu.length };
  }, [menu]);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return menu
      .filter((category) => categoryId === 'all' || category.id === categoryId)
      .map((category) => ({
        ...category,
        products: category.products.filter((product) => {
          if (!term) return true;
          return (
            product.name.toLowerCase().includes(term) ||
            (product.description ?? '').toLowerCase().includes(term)
          );
        }),
      }))
      .filter((category) => category.products.length > 0);
  }, [menu, query, categoryId]);

  const matchCount = filtered.reduce((total, category) => total + category.products.length, 0);

  return (
    <div className="page menu-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Comandero · Fase 1</p>
          <h1>El menú, siempre a mano.</h1>
          <p className="page-lead">
            {state === 'ready'
              ? `${totals.products} productos en ${totals.categories} categorías`
              : 'Cargando el catálogo del local…'}
          </p>
        </div>
        <div className="head-badges">
          <span className="status-chip status-chip-live">
            <span className="status-dot" aria-hidden="true" /> En línea
          </span>
          <span className="status-chip">Solo lectura</span>
        </div>
      </header>

      <div className="notice notice-info">
        <span>
          Estás viendo el menú. La toma de pedidos por mesa llega en la Fase 2; por ahora podés
          revisar productos y modificadores.
        </span>
      </div>

      <div className="menu-toolbar">
        <label className="search-field">
          <SearchIcon size={19} />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar producto…"
            aria-label="Buscar producto"
          />
          {query && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setQuery('')}
              aria-label="Limpiar búsqueda"
            >
              <XIcon size={16} />
            </button>
          )}
        </label>
        <span className="result-count">
          {matchCount} {matchCount === 1 ? 'resultado' : 'resultados'}
        </span>
      </div>

      <div className="chip-row" role="tablist" aria-label="Categorías del menú">
        <button
          type="button"
          role="tab"
          aria-selected={categoryId === 'all'}
          className={`chip ${categoryId === 'all' ? 'is-active' : ''}`}
          onClick={() => setCategoryId('all')}
        >
          Todos
          <span className="chip-count">{totals.products}</span>
        </button>
        {menu.map((category) => (
          <button
            key={category.id}
            type="button"
            role="tab"
            aria-selected={categoryId === category.id}
            className={`chip ${categoryId === category.id ? 'is-active' : ''}`}
            onClick={() => setCategoryId(category.id)}
          >
            {category.name}
            <span className="chip-count">{category.products.length}</span>
          </button>
        ))}
      </div>

      {state === 'loading' && (
        <div className="product-grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div className="card-skeleton" key={index} />
          ))}
        </div>
      )}

      {state === 'error' && (
        <div className="empty-state">
          <h2>No pudimos traer el menú</h2>
          <p>{errorMessage}</p>
          <button type="button" className="button-primary" onClick={() => void loadMenu()}>
            <RefreshIcon size={18} /> Reintentar
          </button>
        </div>
      )}

      {state === 'ready' && filtered.length === 0 && (
        <div className="empty-state">
          <h2>No encontramos nada</h2>
          <p>Probá con otra palabra o quitá el filtro de categoría.</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setQuery('');
              setCategoryId('all');
            }}
          >
            Ver todo el menú
          </button>
        </div>
      )}

      {state === 'ready' && filtered.length > 0 && (
        <div className="menu-sections">
          {filtered.map((category) => (
            <section
              key={category.id}
              className="menu-section"
              aria-labelledby={`cat-${category.id}`}
            >
              <div className="section-row">
                <h2 id={`cat-${category.id}`}>{category.name}</h2>
                <span className="section-count">{category.products.length}</span>
              </div>
              <div className="product-grid">
                {category.products.map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    className="product-card"
                    onClick={() => setSelected({ product, categoryName: category.name })}
                  >
                    <div className="product-card-top">
                      <span className={`station-pill station-${product.station}`}>
                        {product.station === 'kitchen' ? (
                          <FlameIcon size={14} />
                        ) : (
                          <CupIcon size={14} />
                        )}
                        {product.station === 'kitchen' ? 'Cocina' : 'Barra'}
                      </span>
                      {product.modifierGroups.length > 0 && (
                        <span className="modifier-count">
                          {product.modifierGroups.length}{' '}
                          {product.modifierGroups.length === 1 ? 'opción' : 'opciones'}
                        </span>
                      )}
                    </div>
                    <h3>{product.name}</h3>
                    {product.description && <p>{product.description}</p>}
                    <div className="product-card-foot">
                      <span className="price">{formatCents(product.priceCents)}</span>
                      <span className="see-detail">Ver opciones →</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {selected && (
        <div className="sheet-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="product-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet-head">
              <div>
                <p className="eyebrow">{selected.categoryName}</p>
                <h2 id="product-sheet-title">{selected.product.name}</h2>
              </div>
              <button
                type="button"
                className="icon-button"
                onClick={() => setSelected(null)}
                aria-label="Cerrar detalle"
              >
                <XIcon size={20} />
              </button>
            </div>

            {selected.product.description && (
              <p className="sheet-description">{selected.product.description}</p>
            )}

            <div className="sheet-meta">
              <span className={`station-pill station-${selected.product.station}`}>
                {selected.product.station === 'kitchen' ? (
                  <FlameIcon size={14} />
                ) : (
                  <CupIcon size={14} />
                )}
                {selected.product.station === 'kitchen'
                  ? 'Se prepara en cocina'
                  : 'Se prepara en barra'}
              </span>
              <span className="price">{formatCents(selected.product.priceCents)}</span>
            </div>

            {selected.product.modifierGroups.length === 0 ? (
              <p className="sheet-empty">Este producto no tiene modificadores.</p>
            ) : (
              <div className="modifier-groups">
                {selected.product.modifierGroups.map((group) => (
                  <section key={group.id} className="modifier-group">
                    <div className="modifier-group-head">
                      <h3>{group.name}</h3>
                      <span>
                        {group.required
                          ? 'Obligatorio · elegí 1'
                          : `Opcional · hasta ${group.maxSelect}`}
                      </span>
                    </div>
                    <ul>
                      {group.modifiers.map((modifier) => (
                        <li key={modifier.id}>
                          <span>{modifier.name}</span>
                          <span className="modifier-price">
                            {modifier.priceCents === 0
                              ? 'Sin costo'
                              : `+ ${formatCents(modifier.priceCents)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}

            <div className="sheet-foot">
              <p>La carga de pedidos con estos modificadores llega en la Fase 2.</p>
              <button type="button" className="button-primary" onClick={() => setSelected(null)}>
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
