import { useCallback, useEffect, useState } from 'react';
import { ROLE_LABELS, type StaffRole, type UserSummary } from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { formatTime } from '../../lib/format';
import { Modal } from '../../components/Modal';
import { AlertIcon, CheckIcon, PlusIcon } from '../../components/icons';

const STAFF_ROLES: Array<{ value: StaffRole; label: string }> = [
  { value: 'waiter', label: 'Mozo/a' },
  { value: 'kitchen', label: 'Cocina' },
  { value: 'cashier', label: 'Caja' },
];

type Notice = { kind: 'success' | 'error'; text: string };

function PinInputs({
  pin,
  repeat,
  onPin,
  onRepeat,
}: {
  pin: string;
  repeat: string;
  onPin: (value: string) => void;
  onRepeat: (value: string) => void;
}) {
  return (
    <div className="stock-form-row">
      <label>
        <span>PIN (4 dígitos)</span>
        <input
          inputMode="numeric"
          maxLength={4}
          value={pin}
          onChange={(event) => onPin(event.target.value.replace(/\D/g, ''))}
        />
      </label>
      <label>
        <span>Repetir PIN</span>
        <input
          inputMode="numeric"
          maxLength={4}
          value={repeat}
          onChange={(event) => onRepeat(event.target.value.replace(/\D/g, ''))}
        />
      </label>
    </div>
  );
}

function CreateStaffModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (member: UserSummary) => void;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState<StaffRole>('waiter');
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (name.trim().length < 2) {
      setError('Poné el nombre del integrante.');
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError('El PIN debe tener exactamente 4 dígitos.');
      return;
    }
    if (pin !== repeat) {
      setError('Los PINes no coinciden.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.staff.create({ name: name.trim(), role, pin });
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos crear el usuario.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Agregar personal"
      subtitle="El PIN lo define el dueño o encargado"
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? 'Guardando…' : 'Agregar'}
          </button>
        </>
      }
    >
      <div className="stock-form">
        {error && (
          <div className="alert alert-error">
            <AlertIcon size={17} /> <span>{error}</span>
          </div>
        )}
        <label>
          <span>Nombre</span>
          <input value={name} onChange={(event) => setName(event.target.value)} autoFocus />
        </label>
        <label>
          <span>Rol</span>
          <select value={role} onChange={(event) => setRole(event.target.value as StaffRole)}>
            {STAFF_ROLES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <PinInputs pin={pin} repeat={repeat} onPin={setPin} onRepeat={setRepeat} />
      </div>
    </Modal>
  );
}

function ResetStaffPinModal({
  member,
  onClose,
  onDone,
}: {
  member: UserSummary;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [pin, setPin] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (!/^\d{4}$/.test(pin)) {
      setError('El PIN debe tener exactamente 4 dígitos.');
      return;
    }
    if (pin !== repeat) {
      setError('Los PINes no coinciden.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.staff.resetPin(member.id, pin);
      onDone(`PIN actualizado para ${member.name}.`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cambiar el PIN.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Cambiar PIN de ${member.name}`}
      subtitle={`${ROLE_LABELS[member.role]} · el PIN viejo deja de funcionar`}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? 'Guardando…' : 'Cambiar PIN'}
          </button>
        </>
      }
    >
      <div className="stock-form">
        {error && (
          <div className="alert alert-error">
            <AlertIcon size={17} /> <span>{error}</span>
          </div>
        )}
        <PinInputs pin={pin} repeat={repeat} onPin={setPin} onRepeat={setRepeat} />
      </div>
    </Modal>
  );
}

/** Personal del local: el dueño agrega mozos y les asigna el PIN. */
export function StaffSection() {
  const [members, setMembers] = useState<UserSummary[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pinFor, setPinFor] = useState<UserSummary | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMembers(await api.staff.list());
    } catch {
      setMembers([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  async function toggleActive(member: UserSummary) {
    setBusyId(member.id);
    try {
      const updated = await api.staff.update(member.id, { active: !member.active });
      setMembers((current) =>
        (current ?? []).map((item) => (item.id === updated.id ? updated : item)),
      );
      setNotice({
        kind: 'success',
        text: `${updated.name} quedó ${updated.active ? 'activo' : 'desactivado'}.`,
      });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'No pudimos actualizar el usuario.',
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="panel settings-panel">
      <div className="section-head">
        <h2>Personal</h2>
        <span className="section-count">{members?.length ?? 0}</span>
      </div>
      <p className="muted">
        Mozos, cocina y caja. Vos definís el PIN de cada uno y podés cambiarlo si se olvida.
      </p>

      <div className="staff-actions">
        <button
          type="button"
          className="button-primary button-compact"
          onClick={() => setCreateOpen(true)}
        >
          <PlusIcon size={16} /> Agregar personal
        </button>
      </div>

      {notice && (
        <div
          className={`alert ${notice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
          role="status"
        >
          {notice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
          <span>{notice.text}</span>
        </div>
      )}

      {members === null ? (
        <div className="admin-loading">
          <span className="spinner" />
        </div>
      ) : members.length === 0 ? (
        <p className="muted">Todavía no hay personal cargado.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Rol</th>
                <th>Estado</th>
                <th>Último login</th>
                <th aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td>
                    <strong>{member.name}</strong>
                  </td>
                  <td>{ROLE_LABELS[member.role]}</td>
                  <td>
                    <span className={`status-chip ${member.active ? 'status-chip-live' : ''}`}>
                      {member.active ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td>{member.lastLoginAt ? formatTime(member.lastLoginAt) : '—'}</td>
                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="button-small"
                        onClick={() => setPinFor(member)}
                      >
                        Cambiar PIN
                      </button>
                      <button
                        type="button"
                        className="button-small"
                        disabled={busyId === member.id}
                        onClick={() => void toggleActive(member)}
                      >
                        {member.active ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <CreateStaffModal
          onClose={() => setCreateOpen(false)}
          onCreated={(created) => {
            setMembers((current) => [...(current ?? []), created]);
            setNotice({ kind: 'success', text: `${created.name} se sumó al equipo.` });
          }}
        />
      )}

      {pinFor && (
        <ResetStaffPinModal
          member={pinFor}
          onClose={() => setPinFor(null)}
          onDone={(message) => setNotice({ kind: 'success', text: message })}
        />
      )}
    </section>
  );
}
