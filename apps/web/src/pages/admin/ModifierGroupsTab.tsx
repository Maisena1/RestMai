import { useMemo, useState, type FormEvent } from 'react';
import {
  createId,
  formatCents,
  type ModifierGroup,
  type ModifierGroupInput,
  type Product,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { centsToInput, parsePriceInput } from '../../lib/format';
import { AlertIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../../components/icons';
import type { Notify } from './AdminPage';

interface ModifierGroupsTabProps {
  groups: ModifierGroup[];
  products: Product[];
  onChanged: () => Promise<void> | void;
  onNotify: Notify;
}

interface ModifierRow {
  key: string;
  name: string;
  priceInput: string;
  active: boolean;
}

interface GroupFormProps {
  group: ModifierGroup | null;
  onSaved: () => void;
  onCancel: () => void;
  onNotify: Notify;
}

function GroupForm({ group, onSaved, onCancel, onNotify }: GroupFormProps) {
  const [name, setName] = useState(group?.name ?? '');
  const [required, setRequired] = useState(group?.required ?? false);
  const [minSelectInput, setMinSelectInput] = useState(String(group?.minSelect ?? 0));
  const [maxSelectInput, setMaxSelectInput] = useState(String(group?.maxSelect ?? 1));
  const [sortOrderInput, setSortOrderInput] = useState(String(group?.sortOrder ?? 0));
  const [rows, setRows] = useState<ModifierRow[]>(
    group
      ? group.modifiers.map((modifier) => ({
          key: modifier.id,
          name: modifier.name,
          priceInput: centsToInput(modifier.priceCents),
          active: modifier.active,
        }))
      : [],
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function updateRow(key: string, patch: Partial<ModifierRow>) {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function addRow() {
    setRows((current) => [
      ...current,
      { key: createId(), name: '', priceInput: '0,00', active: true },
    ]);
  }

  function removeRow(key: string) {
    setRows((current) => current.filter((row) => row.key !== key));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('El nombre del grupo es obligatorio.');
      return;
    }

    const minSelect = Number(minSelectInput);
    const maxSelect = Number(maxSelectInput);
    if (!Number.isInteger(minSelect) || minSelect < 0) {
      setError('El mínimo debe ser un entero mayor o igual a 0.');
      return;
    }
    if (!Number.isInteger(maxSelect) || maxSelect < 1) {
      setError('El máximo debe ser un entero mayor o igual a 1.');
      return;
    }
    if (maxSelect < minSelect) {
      setError('El máximo no puede ser menor que el mínimo.');
      return;
    }
    if (required && minSelect < 1) {
      setError('Si el grupo es obligatorio, el mínimo debe ser al menos 1.');
      return;
    }
    if (required && rows.length === 0) {
      setError('Un grupo obligatorio necesita al menos una opción.');
      return;
    }

    const parsed: Array<{ name: string; priceCents: number; active: boolean; sortOrder: number }> =
      [];
    for (const [index, row] of rows.entries()) {
      if (!row.name.trim()) {
        setError('Completá el nombre de todas las opciones o eliminá las que estén vacías.');
        return;
      }
      const priceCents = parsePriceInput(row.priceInput);
      if (priceCents === null) {
        setError(`El precio de "${row.name}" no es válido.`);
        return;
      }
      parsed.push({
        name: row.name.trim(),
        priceCents,
        active: row.active,
        sortOrder: (index + 1) * 10,
      });
    }

    const sortOrder = Number(sortOrderInput);
    const payload: ModifierGroupInput = {
      name: name.trim(),
      required,
      minSelect,
      maxSelect,
      sortOrder: Number.isFinite(sortOrder) && sortOrder >= 0 ? Math.floor(sortOrder) : 0,
      modifiers: parsed,
    };

    setSaving(true);
    try {
      if (group) {
        await api.modifierGroups.update(group.id, payload);
        onNotify({ kind: 'success', text: `Grupo "${payload.name}" actualizado.` });
      } else {
        await api.modifierGroups.create(payload);
        onNotify({ kind: 'success', text: `Grupo "${payload.name}" creado.` });
      }
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos guardar el grupo. Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form-panel" aria-labelledby="group-form-title">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{group ? 'Editando' : 'Nuevo'}</p>
          <h2 id="group-form-title">{group ? group.name : 'Agregar grupo de modificadores'}</h2>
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
            <span>Nombre del grupo</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              placeholder="Ej.: Punto de cocción"
              required
            />
          </label>
          <label className="field">
            <span>Mínimo a elegir</span>
            <input
              type="number"
              min={0}
              max={50}
              value={minSelectInput}
              onChange={(event) => setMinSelectInput(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Máximo a elegir</span>
            <input
              type="number"
              min={1}
              max={50}
              value={maxSelectInput}
              onChange={(event) => setMaxSelectInput(event.target.value)}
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
          </label>
        </div>

        <label className="switch-row">
          <input
            type="checkbox"
            checked={required}
            onChange={(event) => setRequired(event.target.checked)}
          />
          <span>
            <strong>Grupo obligatorio</strong>
            <small>El mozo tiene que elegir al menos una opción para este producto.</small>
          </span>
        </label>

        <div className="modifier-editor">
          <div className="modifier-editor-head">
            <h3>Opciones ({rows.length})</h3>
            <button type="button" className="button-secondary button-compact" onClick={addRow}>
              <PlusIcon size={16} /> Agregar opción
            </button>
          </div>

          {rows.length === 0 ? (
            <p className="muted">Todavía no hay opciones. Agregá la primera.</p>
          ) : (
            <div className="modifier-editor-list">
              {rows.map((row, index) => (
                <div key={row.key} className="modifier-editor-row">
                  <span className="row-index">{index + 1}</span>
                  <input
                    value={row.name}
                    onChange={(event) => updateRow(row.key, { name: event.target.value })}
                    placeholder="Ej.: Sin cebolla"
                    aria-label={`Nombre de la opción ${index + 1}`}
                  />
                  <div className="money-input money-input-sm">
                    <span aria-hidden="true">$</span>
                    <input
                      value={row.priceInput}
                      onChange={(event) => updateRow(row.key, { priceInput: event.target.value })}
                      inputMode="decimal"
                      aria-label={`Precio de la opción ${index + 1}`}
                    />
                  </div>
                  <label className="inline-check">
                    <input
                      type="checkbox"
                      checked={row.active}
                      onChange={(event) => updateRow(row.key, { active: event.target.checked })}
                    />
                    Activa
                  </label>
                  <button
                    type="button"
                    className="icon-button icon-button-danger"
                    onClick={() => removeRow(row.key)}
                    aria-label={`Eliminar opción ${index + 1}`}
                    title="Eliminar opción"
                  >
                    <TrashIcon size={17} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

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
            {saving ? 'Guardando…' : group ? 'Guardar cambios' : 'Crear grupo'}
          </button>
        </div>
      </form>
    </section>
  );
}

export function ModifierGroupsTab({
  groups,
  products,
  onChanged,
  onNotify,
}: ModifierGroupsTabProps) {
  const [editing, setEditing] = useState<ModifierGroup | 'new' | null>(null);

  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const product of products) {
      for (const group of product.modifierGroups) {
        counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
      }
    }
    return counts;
  }, [products]);

  async function removeGroup(group: ModifierGroup) {
    const usedBy = usage.get(group.id) ?? 0;
    const extra =
      usedBy > 0 ? ` Se va a quitar de ${usedBy} ${usedBy === 1 ? 'producto' : 'productos'}.` : '';
    if (!window.confirm(`¿Eliminar el grupo "${group.name}"?${extra}`)) return;

    try {
      await api.modifierGroups.remove(group.id);
      onNotify({ kind: 'success', text: `Grupo "${group.name}" eliminado.` });
      await onChanged();
    } catch (err) {
      onNotify({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'No pudimos eliminar el grupo.',
      });
    }
  }

  return (
    <div className="tab-content">
      {editing && (
        <GroupForm
          key={editing === 'new' ? 'new' : editing.id}
          group={editing === 'new' ? null : editing}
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
            <p className="eyebrow">Opciones reutilizables</p>
            <h2>Grupos de modificadores ({groups.length})</h2>
          </div>
          <button
            type="button"
            className="button-primary button-compact"
            onClick={() => setEditing('new')}
          >
            <PlusIcon size={18} /> Nuevo grupo
          </button>
        </div>

        <div className="notice notice-info">
          Los grupos se pueden asignar a varios productos. Si editás las opciones, el cambio se ve
          en todos.
        </div>

        {groups.length === 0 ? (
          <p className="empty-inline">
            Todavía no hay grupos. Creá uno para sumar “sin cebolla”, “punto de cocción” o extras.
          </p>
        ) : (
          <div className="group-card-grid">
            {groups.map((group) => {
              const usedBy = usage.get(group.id) ?? 0;
              return (
                <article key={group.id} className="group-card">
                  <div className="group-card-head">
                    <div>
                      <h3>{group.name}</h3>
                      <p>
                        {group.required
                          ? `Obligatorio · elegí ${group.minSelect}`
                          : `Opcional · hasta ${group.maxSelect}`}
                        {' · '}
                        {usedBy} {usedBy === 1 ? 'producto' : 'productos'}
                      </p>
                    </div>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="icon-button"
                        onClick={() => setEditing(group)}
                        aria-label={`Editar ${group.name}`}
                        title="Editar"
                      >
                        <PencilIcon size={18} />
                      </button>
                      <button
                        type="button"
                        className="icon-button icon-button-danger"
                        onClick={() => void removeGroup(group)}
                        aria-label={`Eliminar ${group.name}`}
                        title="Eliminar"
                      >
                        <TrashIcon size={18} />
                      </button>
                    </div>
                  </div>

                  {group.modifiers.length === 0 ? (
                    <p className="muted">Sin opciones cargadas.</p>
                  ) : (
                    <ul className="modifier-chip-list">
                      {group.modifiers.map((modifier) => (
                        <li key={modifier.id} className={modifier.active ? '' : 'is-inactive'}>
                          <span>{modifier.name}</span>
                          <span>
                            {modifier.priceCents === 0
                              ? 'Sin costo'
                              : `+ ${formatCents(modifier.priceCents)}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
