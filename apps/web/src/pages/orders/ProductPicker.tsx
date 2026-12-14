import { useMemo, useState } from 'react';
import {
  formatCents,
  type AddOrderItemInput,
  type FrequentProduct,
  type MenuCategory,
  type ModifierGroup,
  type Product,
} from '@restmai/shared';
import { ApiError } from '../../lib/api';
import { Modal } from '../../components/Modal';
import { CupIcon, FlameIcon, PlusIcon, SearchIcon, XIcon } from '../../components/icons';

interface ProductPickerProps {
  menu: MenuCategory[];
  frequent: FrequentProduct[];
  onPick: (product: Product, categoryName: string) => void;
}

export function ProductPicker({ menu, frequent, onPick }: ProductPickerProps) {
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('all');

  const productIndex = useMemo(() => {
    const map = new Map<string, { product: Product; categoryName: string }>();
    for (const category of menu) {
      for (const product of category.products) {
        map.set(product.id, { product, categoryName: category.name });
      }
    }
    return map;
  }, [menu]);

  const frequentProducts = useMemo(
    () =>
      frequent
        .map((entry) => productIndex.get(entry.productId))
        .filter((entry): entry is { product: Product; categoryName: string } => Boolean(entry))
        .slice(0, 6),
    [frequent, productIndex],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return menu
      .filter((category) => categoryId === 'all' || category.id === categoryId)
      .map((category) => ({
        ...category,
        products: category.products.filter(
          (product) =>
            !term ||
            product.name.toLowerCase().includes(term) ||
            (product.description ?? '').toLowerCase().includes(term),
        ),
      }))
      .filter((category) => category.products.length > 0);
  }, [menu, query, categoryId]);

  return (
    <div className="composer">
      <label className="search-field search-field-sm composer-search">
        <SearchIcon size={18} />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar en el menú…"
          aria-label="Buscar producto para agregar"
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            onClick={() => setQuery('')}
            aria-label="Limpiar búsqueda"
          >
            <XIcon size={15} />
          </button>
        )}
      </label>

      {frequentProducts.length > 0 && !query && categoryId === 'all' && (
        <div className="frequent-block">
          <div className="composer-subhead">
            <h3>Más pedidos</h3>
            <span>Acceso rápido</span>
          </div>
          <div className="frequent-row">
            {frequentProducts.map(({ product, categoryName }) => (
              <button
                key={product.id}
                type="button"
                className="frequent-chip"
                onClick={() => onPick(product, categoryName)}
              >
                <span>{product.name}</span>
                <span>{formatCents(product.priceCents)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="chip-row composer-chips" role="tablist" aria-label="Categorías para agregar">
        <button
          type="button"
          role="tab"
          aria-selected={categoryId === 'all'}
          className={`chip ${categoryId === 'all' ? 'is-active' : ''}`}
          onClick={() => setCategoryId('all')}
        >
          Todos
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
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="empty-inline">No encontramos productos con esa búsqueda.</p>
      ) : (
        <div className="composer-sections">
          {filtered.map((category) => (
            <section key={category.id} className="composer-section">
              <h3>
                {category.name}
                <span>{category.products.length}</span>
              </h3>
              <ul className="composer-list">
                {category.products.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      className="composer-item"
                      onClick={() => onPick(product, category.name)}
                    >
                      <span className={`station-icon station-icon-${product.station}`}>
                        {product.station === 'kitchen' ? (
                          <FlameIcon size={15} />
                        ) : (
                          <CupIcon size={15} />
                        )}
                      </span>
                      <span className="composer-item-main">
                        <span className="composer-item-name">{product.name}</span>
                        {product.description && (
                          <span className="composer-item-desc">{product.description}</span>
                        )}
                        {product.modifierGroups.length > 0 && (
                          <span className="composer-item-meta">
                            {product.modifierGroups.length}{' '}
                            {product.modifierGroups.length === 1
                              ? 'grupo de opciones'
                              : 'grupos de opciones'}
                          </span>
                        )}
                      </span>
                      <span className="composer-item-price">
                        {formatCents(product.priceCents)}
                        <span className="composer-add">
                          <PlusIcon size={15} />
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

interface ProductOrderSheetProps {
  product: Product;
  categoryName: string;
  onClose: () => void;
  onAdd: (input: AddOrderItemInput) => Promise<void>;
}

export function ProductOrderSheet({
  product,
  categoryName,
  onClose,
  onAdd,
}: ProductOrderSheetProps) {
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const chosen = useMemo(() => {
    const list: Array<{ group: ModifierGroup; id: string; name: string; priceCents: number }> = [];
    for (const group of product.modifierGroups) {
      const ids = selections[group.id] ?? [];
      for (const modifier of group.modifiers) {
        if (ids.includes(modifier.id)) {
          list.push({
            group,
            id: modifier.id,
            name: modifier.name,
            priceCents: modifier.priceCents,
          });
        }
      }
    }
    return list;
  }, [product.modifierGroups, selections]);

  const unitPriceCents =
    product.priceCents + chosen.reduce((total, modifier) => total + modifier.priceCents, 0);
  const totalCents = unitPriceCents * quantity;

  function toggleModifier(group: ModifierGroup, modifierId: string) {
    setError(null);
    setSelections((current) => {
      const ids = current[group.id] ?? [];
      if (group.maxSelect === 1) {
        return { ...current, [group.id]: ids.includes(modifierId) ? [] : [modifierId] };
      }
      if (ids.includes(modifierId)) {
        return { ...current, [group.id]: ids.filter((id) => id !== modifierId) };
      }
      if (ids.length >= group.maxSelect) return current;
      return { ...current, [group.id]: [...ids, modifierId] };
    });
  }

  async function handleSubmit() {
    for (const group of product.modifierGroups) {
      const count = (selections[group.id] ?? []).length;
      if (count < group.minSelect) {
        setError(
          `Elegí ${group.minSelect === 1 ? 'una opción' : `al menos ${group.minSelect}`} de "${group.name}".`,
        );
        return;
      }
    }

    setAdding(true);
    setError(null);
    try {
      await onAdd({
        productId: product.id,
        quantity,
        notes: notes.trim() ? notes.trim() : null,
        modifierIds: chosen.map((modifier) => modifier.id),
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos agregar el producto. Probá de nuevo.',
      );
    } finally {
      setAdding(false);
    }
  }

  return (
    <Modal
      title={product.name}
      subtitle={categoryName}
      onClose={() => {
        if (!adding) onClose();
      }}
      footer={
        <>
          <div className="sheet-total">
            <span>Total del ítem</span>
            <strong>{formatCents(totalCents)}</strong>
          </div>
          <button
            type="button"
            className="button-primary"
            onClick={() => void handleSubmit()}
            disabled={adding}
          >
            {adding ? 'Agregando…' : 'Agregar al pedido'}
          </button>
        </>
      }
    >
      <div className="order-sheet">
        <div className="sheet-qty-row">
          <div className="stepper stepper-lg">
            <button
              type="button"
              onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              disabled={quantity <= 1}
              aria-label="Restar cantidad"
            >
              −
            </button>
            <span aria-live="polite">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((value) => Math.min(99, value + 1))}
              aria-label="Sumar cantidad"
            >
              +
            </button>
          </div>
          <span className="sheet-unit-price">{formatCents(unitPriceCents)} c/u</span>
        </div>

        {product.description && <p className="sheet-description">{product.description}</p>}

        {product.modifierGroups.map((group) => {
          const ids = selections[group.id] ?? [];
          return (
            <section key={group.id} className="modifier-group">
              <div className="modifier-group-head">
                <h3>
                  {group.name}
                  {group.required && <span className="required-dot">Obligatorio</span>}
                </h3>
                <span>
                  {group.maxSelect === 1
                    ? 'Elegí 1'
                    : `Hasta ${group.maxSelect}${group.minSelect > 0 ? ` · mínimo ${group.minSelect}` : ''}`}
                </span>
              </div>
              <div className={group.maxSelect === 1 ? 'option-list' : 'option-grid'}>
                {group.modifiers
                  .filter((modifier) => modifier.active)
                  .map((modifier) => {
                    const selected = ids.includes(modifier.id);
                    const maxed = !selected && group.maxSelect > 1 && ids.length >= group.maxSelect;
                    return (
                      <button
                        key={modifier.id}
                        type="button"
                        className={`option ${selected ? 'is-selected' : ''}`}
                        onClick={() => toggleModifier(group, modifier.id)}
                        aria-pressed={selected}
                        disabled={maxed}
                      >
                        <span className="option-name">{modifier.name}</span>
                        <span className="option-price">
                          {modifier.priceCents === 0
                            ? 'Sin costo'
                            : `+ ${formatCents(modifier.priceCents)}`}
                        </span>
                      </button>
                    );
                  })}
              </div>
            </section>
          );
        })}

        <label className="field">
          <span>Nota para cocina (opcional)</span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={200}
            rows={2}
            placeholder="Ej.: sin sal, bien cocido, alergia a frutos secos…"
          />
        </label>

        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
