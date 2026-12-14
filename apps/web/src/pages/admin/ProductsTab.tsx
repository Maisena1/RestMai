import { useMemo, useState, type FormEvent } from 'react';
import {
  formatCents,
  type Category,
  type ModifierGroup,
  type Product,
  type ProductInput,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { centsToInput, parsePriceInput } from '../../lib/format';
import {
  AlertIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  TrashIcon,
  XIcon,
} from '../../components/icons';
import type { CatalogData, Notify } from './AdminPage';

interface ProductsTabProps {
  data: CatalogData;
  onChanged: () => Promise<void> | void;
  onNotify: Notify;
}

interface ProductFormProps {
  product: Product | null;
  categories: Category[];
  groups: ModifierGroup[];
  onSaved: () => void;
  onCancel: () => void;
  onNotify: Notify;
}

function ProductForm({
  product,
  categories,
  groups,
  onSaved,
  onCancel,
  onNotify,
}: ProductFormProps) {
  const [name, setName] = useState(product?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [categoryId, setCategoryId] = useState(
    product?.categoryId ??
      categories.find((category) => category.active)?.id ??
      categories[0]?.id ??
      '',
  );
  const [priceInput, setPriceInput] = useState(product ? centsToInput(product.priceCents) : '');
  const [station, setStation] = useState<'kitchen' | 'bar'>(product?.station ?? 'kitchen');
  const [active, setActive] = useState(product?.active ?? true);
  const [sortOrderInput, setSortOrderInput] = useState(String(product?.sortOrder ?? 0));
  const [groupIds, setGroupIds] = useState<string[]>(
    product?.modifierGroups.map((group) => group.id) ?? [],
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function toggleGroup(groupId: string) {
    setGroupIds((current) =>
      current.includes(groupId) ? current.filter((id) => id !== groupId) : [...current, groupId],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const priceCents = parsePriceInput(priceInput);
    if (!name.trim()) {
      setError('El nombre del producto es obligatorio.');
      return;
    }
    if (!categoryId) {
      setError('Elegí una categoría. Si no hay ninguna, creala primero.');
      return;
    }
    if (priceCents === null) {
      setError('Ingresá un precio válido en pesos, por ejemplo 15900,00.');
      return;
    }

    const sortOrder = Number(sortOrderInput);
    const payload: ProductInput = {
      name: name.trim(),
      description: description.trim() ? description.trim() : null,
      categoryId,
      priceCents,
      station,
      active,
      sortOrder: Number.isFinite(sortOrder) && sortOrder >= 0 ? Math.floor(sortOrder) : 0,
      modifierGroupIds: groupIds,
    };

    setSaving(true);
    try {
      if (product) {
        await api.products.update(product.id, payload);
        onNotify({ kind: 'success', text: `Producto "${payload.name}" actualizado.` });
      } else {
        await api.products.create(payload);
        onNotify({ kind: 'success', text: `Producto "${payload.name}" creado.` });
      }
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos guardar el producto. Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form-panel" aria-labelledby="product-form-title">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{product ? 'Editando' : 'Nuevo'}</p>
          <h2 id="product-form-title">{product ? product.name : 'Agregar producto'}</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onCancel}
          aria-label="Cerrar formulario"
        >
          <XIcon size={20} />
        </button>
      </div>

      <form onSubmit={(event) => void handleSubmit(event)} className="admin-form">
        <div className="form-grid">
          <label className="field field-wide">
            <span>Nombre</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="Ej.: Risotto de hongos"
              required
            />
          </label>

          <label className="field">
            <span>Categoría</span>
            <select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              required
            >
              <option value="" disabled>
                Elegí una categoría
              </option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.active ? '' : ' (inactiva)'}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Precio (pesos)</span>
            <div className="money-input">
              <span aria-hidden="true">$</span>
              <input
                value={priceInput}
                onChange={(event) => setPriceInput(event.target.value)}
                inputMode="decimal"
                placeholder="15900,00"
                required
              />
            </div>
            <small>
              Se guarda en centavos: {priceInput ? (parsePriceInput(priceInput) ?? '—') : '—'}
            </small>
          </label>

          <label className="field">
            <span>Estación</span>
            <select
              value={station}
              onChange={(event) => setStation(event.target.value === 'bar' ? 'bar' : 'kitchen')}
            >
              <option value="kitchen">Cocina</option>
              <option value="bar">Barra</option>
            </select>
          </label>

          <label className="field">
            <span>Orden</span>
            <input
              type="number"
              min={0}
              max={100000}
              value={sortOrderInput}
              onChange={(event) => setSortOrderInput(event.target.value)}
            />
          </label>

          <label className="field field-wide">
            <span>Descripción</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Ingredientes, guarnición, detalles…"
            />
          </label>
        </div>

        <label className="switch-row">
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
          />
          <span>
            <strong>Producto activo</strong>
            <small>Si lo desactivás, no aparece en el menú del mozo.</small>
          </span>
        </label>

        <fieldset className="group-picker">
          <legend>Grupos de modificadores</legend>
          {groups.length === 0 ? (
            <p className="muted">
              Todavía no hay grupos. Creá uno en la pestaña “Modificadores” y después volvé acá.
            </p>
          ) : (
            <div className="group-picker-grid">
              {groups.map((group) => {
                const checked = groupIds.includes(group.id);
                return (
                  <label key={group.id} className={`check-tile ${checked ? 'is-checked' : ''}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGroup(group.id)}
                    />
                    <span>
                      <strong>{group.name}</strong>
                      <small>
                        {group.modifiers.length} opciones ·{' '}
                        {group.required ? 'obligatorio' : 'opcional'}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertIcon size={18} />
            <span>{error}</span>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="button-secondary" onClick={onCancel}>
            Cancelar
          </button>
          <button type="submit" className="button-primary" disabled={saving}>
            {saving ? 'Guardando…' : product ? 'Guardar cambios' : 'Crear producto'}
          </button>
        </div>
      </form>
    </section>
  );
}

export function ProductsTab({ data, onChanged, onNotify }: ProductsTabProps) {
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [query, setQuery] = useState('');

  const categoryById = useMemo(
    () => new Map(data.categories.map((category) => [category.id, category])),
    [data.categories],
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return data.products;
    return data.products.filter((product) => {
      const category = categoryById.get(product.categoryId)?.name ?? '';
      return product.name.toLowerCase().includes(term) || category.toLowerCase().includes(term);
    });
  }, [data.products, query, categoryById]);

  async function removeProduct(product: Product) {
    const confirmed = window.confirm(
      `¿Eliminar "${product.name}" del catálogo? Esta acción no se puede deshacer.`,
    );
    if (!confirmed) return;

    try {
      await api.products.remove(product.id);
      onNotify({ kind: 'success', text: `Producto "${product.name}" eliminado.` });
      await onChanged();
    } catch (err) {
      onNotify({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'No pudimos eliminar el producto.',
      });
    }
  }

  return (
    <div className="tab-content">
      {editing && (
        <ProductForm
          key={editing === 'new' ? 'new' : editing.id}
          product={editing === 'new' ? null : editing}
          categories={data.categories}
          groups={data.groups}
          onSaved={() => {
            setEditing(null);
            void onChanged();
          }}
          onCancel={() => setEditing(null)}
          onNotify={onNotify}
        />
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Catálogo</p>
            <h2>Productos ({data.products.length})</h2>
          </div>
          <button
            type="button"
            className="button-primary button-compact"
            onClick={() => setEditing('new')}
            disabled={data.categories.length === 0}
          >
            <PlusIcon size={18} /> Nuevo producto
          </button>
        </div>

        {data.categories.length === 0 && (
          <div className="notice notice-warning">
            Primero creá una categoría para poder cargar productos.
          </div>
        )}

        <div className="list-toolbar">
          <label className="search-field search-field-sm">
            <SearchIcon size={17} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por producto o categoría…"
              aria-label="Buscar producto"
            />
          </label>
          <span className="result-count">
            {filtered.length} de {data.products.length}
          </span>
        </div>

        {filtered.length === 0 ? (
          <p className="empty-inline">No hay productos que coincidan con la búsqueda.</p>
        ) : (
          <div className="admin-list">
            {filtered.map((product) => (
              <article key={product.id} className="admin-row product-row">
                <div className="admin-row-main">
                  <div className="admin-row-title">
                    <h3>{product.name}</h3>
                    {!product.active && <span className="badge badge-muted">Inactivo</span>}
                    <span className={`station-pill station-${product.station}`}>
                      {product.station === 'kitchen' ? 'Cocina' : 'Barra'}
                    </span>
                  </div>
                  <p>
                    {categoryById.get(product.categoryId)?.name ?? 'Sin categoría'} ·{' '}
                    {product.modifierGroups.length} grupos de opciones
                  </p>
                </div>
                <span className="admin-row-price">{formatCents(product.priceCents)}</span>
                <div className="row-actions">
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => setEditing(product)}
                    aria-label={`Editar ${product.name}`}
                    title="Editar"
                  >
                    <PencilIcon size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-button icon-button-danger"
                    onClick={() => void removeProduct(product)}
                    aria-label={`Eliminar ${product.name}`}
                    title="Eliminar"
                  >
                    <TrashIcon size={18} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
