import { useMemo, useState, type FormEvent } from 'react';
import type { Category, CategoryInput, Product } from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { AlertIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../../components/icons';
import type { Notify } from './AdminPage';

interface CategoriesTabProps {
  categories: Category[];
  products: Product[];
  onChanged: () => Promise<void> | void;
  onNotify: Notify;
}

interface CategoryFormProps {
  category: Category | null;
  onSaved: () => void;
  onCancel: () => void;
  onNotify: Notify;
}

function CategoryForm({ category, onSaved, onCancel, onNotify }: CategoryFormProps) {
  const [name, setName] = useState(category?.name ?? '');
  const [sortOrderInput, setSortOrderInput] = useState(String(category?.sortOrder ?? 0));
  const [active, setActive] = useState(category?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('El nombre de la categoría es obligatorio.');
      return;
    }

    const sortOrder = Number(sortOrderInput);
    const payload: CategoryInput = {
      name: name.trim(),
      sortOrder: Number.isFinite(sortOrder) && sortOrder >= 0 ? Math.floor(sortOrder) : 0,
      active,
    };

    setSaving(true);
    try {
      if (category) {
        await api.categories.update(category.id, payload);
        onNotify({ kind: 'success', text: `Categoría "${payload.name}" actualizada.` });
      } else {
        await api.categories.create(payload);
        onNotify({ kind: 'success', text: `Categoría "${payload.name}" creada.` });
      }
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos guardar la categoría. Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form-panel" aria-labelledby="category-form-title">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{category ? 'Editando' : 'Nueva'}</p>
          <h2 id="category-form-title">{category ? category.name : 'Agregar categoría'}</h2>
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
              maxLength={60}
              placeholder="Ej.: Especiales de la casa"
              required
            />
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
            <small>Número más bajo aparece primero.</small>
          </label>
        </div>

        <label className="switch-row">
          <input
            type="checkbox"
            checked={active}
            onChange={(event) => setActive(event.target.checked)}
          />
          <span>
            <strong>Categoría activa</strong>
            <small>Si la desactivás, no se muestra en el menú.</small>
          </span>
        </label>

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
            {saving ? 'Guardando…' : category ? 'Guardar cambios' : 'Crear categoría'}
          </button>
        </div>
      </form>
    </section>
  );
}

export function CategoriesTab({ categories, products, onChanged, onNotify }: CategoriesTabProps) {
  const [editing, setEditing] = useState<Category | 'new' | null>(null);

  const productCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of products) {
      counts.set(product.categoryId, (counts.get(product.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [products]);

  async function removeCategory(category: Category) {
    const count = productCount.get(category.id) ?? 0;
    if (count > 0) {
      onNotify({
        kind: 'error',
        text: `No podés eliminar "${category.name}": tiene ${count} productos.`,
      });
      return;
    }
    if (!window.confirm(`¿Eliminar la categoría "${category.name}"?`)) return;

    try {
      await api.categories.remove(category.id);
      onNotify({ kind: 'success', text: `Categoría "${category.name}" eliminada.` });
      await onChanged();
    } catch (err) {
      onNotify({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'No pudimos eliminar la categoría.',
      });
    }
  }

  return (
    <div className="tab-content">
      {editing && (
        <CategoryForm
          key={editing === 'new' ? 'new' : editing.id}
          category={editing === 'new' ? null : editing}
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
            <p className="eyebrow">Organización</p>
            <h2>Categorías ({categories.length})</h2>
          </div>
          <button
            type="button"
            className="button-primary button-compact"
            onClick={() => setEditing('new')}
          >
            <PlusIcon size={18} /> Nueva categoría
          </button>
        </div>

        {categories.length === 0 ? (
          <p className="empty-inline">Todavía no hay categorías. Creá la primera para empezar.</p>
        ) : (
          <div className="admin-list">
            {categories.map((category) => {
              const count = productCount.get(category.id) ?? 0;
              return (
                <article key={category.id} className="admin-row category-row">
                  <div className="admin-row-main">
                    <div className="admin-row-title">
                      <h3>{category.name}</h3>
                      <span className={`badge ${category.active ? 'badge-ok' : 'badge-muted'}`}>
                        {category.active ? 'Activa' : 'Inactiva'}
                      </span>
                    </div>
                    <p>
                      Orden {category.sortOrder} · {count} {count === 1 ? 'producto' : 'productos'}
                    </p>
                  </div>
                  <span className="admin-row-price">{count} prod.</span>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setEditing(category)}
                      aria-label={`Editar ${category.name}`}
                      title="Editar"
                    >
                      <PencilIcon size={18} />
                    </button>
                    <button
                      type="button"
                      className="icon-button icon-button-danger"
                      onClick={() => void removeCategory(category)}
                      aria-label={`Eliminar ${category.name}`}
                      title={count > 0 ? 'No se puede eliminar: tiene productos' : 'Eliminar'}
                    >
                      <TrashIcon size={18} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
