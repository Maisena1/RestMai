import { useState, type FormEvent } from 'react';
import type {
  AreaInput,
  AreaWithTables,
  TableInput,
  TableUpdate,
  TableWithOrder,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { AlertIcon, PencilIcon, PlusIcon, TrashIcon, XIcon } from '../../components/icons';
import type { Notify } from './AdminPage';

const TABLE_STATUS_LABELS: Record<TableWithOrder['status'], string> = {
  free: 'Libre',
  occupied: 'Ocupada',
  delayed: 'Demorada',
  bill_requested: 'Pidió cuenta',
};

interface TablesAdminTabProps {
  areas: AreaWithTables[];
  onChanged: () => Promise<void> | void;
  onNotify: Notify;
}

interface AreaFormProps {
  area: AreaWithTables | null;
  onSaved: () => void;
  onCancel: () => void;
  onNotify: Notify;
}

function AreaForm({ area, onSaved, onCancel, onNotify }: AreaFormProps) {
  const [name, setName] = useState(area?.name ?? '');
  const [sortOrderInput, setSortOrderInput] = useState(String(area?.sortOrder ?? 0));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('El nombre del área es obligatorio.');
      return;
    }
    const sortOrder = Number(sortOrderInput);
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      setError('El orden debe ser un número entero mayor o igual a 0.');
      return;
    }

    const payload: AreaInput = { name: name.trim(), sortOrder };
    setSaving(true);
    try {
      if (area) {
        await api.areas.update(area.id, payload);
        onNotify({ kind: 'success', text: `Área "${payload.name}" actualizada.` });
      } else {
        await api.areas.create(payload);
        onNotify({ kind: 'success', text: `Área "${payload.name}" creada.` });
      }
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos guardar el área. Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form-panel" aria-labelledby="area-form-title">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{area ? 'Editando' : 'Nueva'}</p>
          <h2 id="area-form-title">{area ? area.name : 'Agregar área'}</h2>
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
              maxLength={40}
              placeholder="Ej.: Patio, Terraza, Barra"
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
            {saving ? 'Guardando…' : area ? 'Guardar cambios' : 'Crear área'}
          </button>
        </div>
      </form>
    </section>
  );
}

interface TableFormProps {
  table: TableWithOrder | null;
  areas: AreaWithTables[];
  initialAreaId: string;
  onSaved: () => void;
  onCancel: () => void;
  onNotify: Notify;
}

function TableForm({ table, areas, initialAreaId, onSaved, onCancel, onNotify }: TableFormProps) {
  const [name, setName] = useState(table?.name ?? '');
  const [seatsInput, setSeatsInput] = useState(String(table?.seats ?? 4));
  const [areaId, setAreaId] = useState(table?.areaId ?? initialAreaId);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('El nombre de la mesa es obligatorio.');
      return;
    }
    const seats = Number(seatsInput);
    if (!Number.isInteger(seats) || seats < 1 || seats > 50) {
      setError('Los cubiertos deben ser un número entero entre 1 y 50.');
      return;
    }
    if (!areas.some((area) => area.id === areaId)) {
      setError('Elegí un área para la mesa.');
      return;
    }

    setSaving(true);
    try {
      if (table) {
        const payload: TableUpdate = { name: name.trim(), seats, areaId };
        await api.tables.update(table.id, payload);
        onNotify({ kind: 'success', text: `Mesa "${payload.name}" actualizada.` });
      } else {
        const payload: TableInput = { name: name.trim(), seats, areaId };
        await api.tables.create(payload);
        onNotify({ kind: 'success', text: `Mesa "${payload.name}" creada.` });
      }
      onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'No pudimos guardar la mesa. Probá de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel form-panel" aria-labelledby="table-form-title">
      <div className="panel-head">
        <div>
          <p className="eyebrow">{table ? 'Editando' : 'Nueva'}</p>
          <h2 id="table-form-title">{table ? table.name : 'Agregar mesa'}</h2>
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
              maxLength={40}
              placeholder="Ej.: Mesa 12, Barra 2"
              required
            />
          </label>
          <label className="field">
            <span>Cubiertos</span>
            <input
              type="number"
              min={1}
              max={50}
              value={seatsInput}
              onChange={(event) => setSeatsInput(event.target.value)}
            />
            <small>Cantidad de personas que entran.</small>
          </label>
          <label className="field">
            <span>Área</span>
            <select value={areaId} onChange={(event) => setAreaId(event.target.value)} required>
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
          </label>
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
            {saving ? 'Guardando…' : table ? 'Guardar cambios' : 'Crear mesa'}
          </button>
        </div>
      </form>
    </section>
  );
}

export function TablesAdminTab({ areas, onChanged, onNotify }: TablesAdminTabProps) {
  const [areaForm, setAreaForm] = useState<{ area: AreaWithTables | null } | null>(null);
  const [tableForm, setTableForm] = useState<{
    table: TableWithOrder | null;
    areaId: string;
  } | null>(null);

  const totalTables = areas.reduce((total, area) => total + area.tables.length, 0);

  async function removeArea(area: AreaWithTables) {
    if (area.tables.length > 0) {
      onNotify({
        kind: 'error',
        text: `No podés eliminar "${area.name}": tiene ${area.tables.length} ${area.tables.length === 1 ? 'mesa' : 'mesas'}.`,
      });
      return;
    }
    if (!window.confirm(`¿Eliminar el área "${area.name}"?`)) return;

    try {
      await api.areas.remove(area.id);
      onNotify({ kind: 'success', text: `Área "${area.name}" eliminada.` });
      await onChanged();
    } catch (err) {
      onNotify({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'No pudimos eliminar el área.',
      });
    }
  }

  async function removeTable(table: TableWithOrder) {
    if (
      !window.confirm(
        `¿Eliminar la mesa "${table.name}"? Los pedidos cerrados se conservan en el historial.`,
      )
    ) {
      return;
    }

    try {
      await api.tables.remove(table.id);
      onNotify({ kind: 'success', text: `Mesa "${table.name}" eliminada.` });
      await onChanged();
    } catch (err) {
      onNotify({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'No pudimos eliminar la mesa.',
      });
    }
  }

  return (
    <div className="tab-content">
      {areaForm && (
        <AreaForm
          key={areaForm.area ? areaForm.area.id : 'new-area'}
          area={areaForm.area}
          onSaved={() => {
            setAreaForm(null);
            void onChanged();
          }}
          onCancel={() => setAreaForm(null)}
          onNotify={onNotify}
        />
      )}

      {tableForm && (
        <TableForm
          key={tableForm.table ? tableForm.table.id : `new-${tableForm.areaId}`}
          table={tableForm.table}
          areas={areas}
          initialAreaId={tableForm.areaId}
          onSaved={() => {
            setTableForm(null);
            void onChanged();
          }}
          onCancel={() => setTableForm(null)}
          onNotify={onNotify}
        />
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">Salón</p>
            <h2>Áreas y mesas ({totalTables})</h2>
          </div>
          <div className="salon-admin-actions">
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() => setAreaForm({ area: null })}
            >
              <PlusIcon size={18} /> Nueva área
            </button>
            <button
              type="button"
              className="button-primary button-compact"
              disabled={areas.length === 0}
              title={areas.length === 0 ? 'Primero creá un área' : undefined}
              onClick={() => setTableForm({ table: null, areaId: areas[0]?.id ?? '' })}
            >
              <PlusIcon size={18} /> Nueva mesa
            </button>
          </div>
        </div>

        {areas.length === 0 ? (
          <p className="empty-inline">
            Todavía no hay áreas en el salón. Creá la primera (por ejemplo, “Salón”) para poder
            agregar mesas.
          </p>
        ) : (
          <div className="salon-admin-areas">
            {areas.map((area) => (
              <section key={area.id} className="salon-admin-area" aria-label={`Área ${area.name}`}>
                <div className="salon-admin-area-head">
                  <div>
                    <h3>{area.name}</h3>
                    <p>
                      Orden {area.sortOrder} · {area.tables.length}{' '}
                      {area.tables.length === 1 ? 'mesa' : 'mesas'}
                    </p>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button-secondary button-compact"
                      onClick={() => setTableForm({ table: null, areaId: area.id })}
                    >
                      <PlusIcon size={16} /> Mesa
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setAreaForm({ area })}
                      aria-label={`Editar área ${area.name}`}
                      title="Editar área"
                    >
                      <PencilIcon size={18} />
                    </button>
                    <button
                      type="button"
                      className="icon-button icon-button-danger"
                      onClick={() => void removeArea(area)}
                      aria-label={`Eliminar área ${area.name}`}
                      title={
                        area.tables.length > 0
                          ? 'No se puede eliminar: tiene mesas'
                          : 'Eliminar área'
                      }
                    >
                      <TrashIcon size={18} />
                    </button>
                  </div>
                </div>

                {area.tables.length === 0 ? (
                  <p className="empty-inline">Sin mesas en esta área.</p>
                ) : (
                  <div className="admin-list">
                    {area.tables.map((table) => (
                      <article key={table.id} className="admin-row">
                        <div className="admin-row-main">
                          <div className="admin-row-title">
                            <h3>{table.name}</h3>
                            <span
                              className={`badge ${table.status === 'free' ? 'badge-ok' : 'badge-muted'}`}
                            >
                              {TABLE_STATUS_LABELS[table.status]}
                            </span>
                          </div>
                          <p>
                            {table.seats} {table.seats === 1 ? 'cubierto' : 'cubiertos'}
                          </p>
                        </div>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-button"
                            onClick={() => setTableForm({ table, areaId: table.areaId })}
                            aria-label={`Editar ${table.name}`}
                            title="Editar mesa"
                          >
                            <PencilIcon size={18} />
                          </button>
                          <button
                            type="button"
                            className="icon-button icon-button-danger"
                            onClick={() => void removeTable(table)}
                            aria-label={`Eliminar ${table.name}`}
                            title="Eliminar mesa"
                          >
                            <TrashIcon size={18} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
