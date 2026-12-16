import { useCallback, useEffect, useState } from 'react';
import {
  canManageCatalog,
  canViewStaff,
  canViewUsers,
  ROLE_LABELS,
  SERVICE_MODE_DESCRIPTIONS,
  SERVICE_MODE_LABELS,
  type ServiceMode,
  type UserSummary,
} from '@restmai/shared';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../auth/useAuth';
import { useLocationSettings } from '../../location/useLocationSettings';
import { readTheme, setTheme, type Theme } from '../../lib/theme';
import { Modal } from '../../components/Modal';
import { AlertIcon, CheckIcon, GearIcon } from '../../components/icons';
import { ConnectionPanel } from './ConnectionPanel';
import { PrinterSection } from './PrinterSection';
import { StaffSection } from './StaffSection';

type Notice = { kind: 'success' | 'error'; text: string };

function ResetPinModal({
  user,
  onClose,
  onDone,
}: {
  user: UserSummary;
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
      await api.users.resetPin(user.id, pin);
      onDone(`PIN actualizado para ${user.name}.`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No pudimos cambiar el PIN.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Cambiar PIN de ${user.name}`}
      subtitle={`${ROLE_LABELS[user.role]} · el PIN viejo deja de funcionar`}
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
        <label>
          <span>PIN nuevo (4 dígitos)</span>
          <input
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
            autoFocus
          />
        </label>
        <label>
          <span>Repetir PIN</span>
          <input
            inputMode="numeric"
            maxLength={4}
            value={repeat}
            onChange={(event) => setRepeat(event.target.value.replace(/\D/g, ''))}
          />
        </label>
      </div>
    </Modal>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const { settings, refresh } = useLocationSettings();
  const [theme, setThemeState] = useState<Theme>(() => readTheme());
  const [mode, setMode] = useState<ServiceMode>(settings?.serviceMode ?? 'full');
  const [target, setTarget] = useState(String(settings?.prepTargetMinutes ?? 15));
  const [restaurantName, setRestaurantName] = useState(settings?.locationName ?? '');
  const [savingName, setSavingName] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [savingTarget, setSavingTarget] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [users, setUsers] = useState<UserSummary[] | null>(null);
  const [pinUser, setPinUser] = useState<UserSummary | null>(null);

  const canConfigure = Boolean(user && canManageCatalog(user.role));
  const canSeeUsers = Boolean(user && canViewUsers(user.role));
  const canSeeStaff = Boolean(user && canViewStaff(user.role));

  useEffect(() => {
    if (settings) {
      setMode(settings.serviceMode);
      setTarget(String(settings.prepTargetMinutes));
      setRestaurantName(settings.locationName);
    }
  }, [settings]);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const loadUsers = useCallback(async () => {
    try {
      setUsers(await api.users.list());
    } catch {
      setUsers([]);
    }
  }, []);

  useEffect(() => {
    if (canSeeUsers) void loadUsers();
  }, [canSeeUsers, loadUsers]);

  function chooseTheme(next: Theme) {
    setTheme(next);
    setThemeState(next);
  }

  async function saveName() {
    const trimmed = restaurantName.trim();
    if (trimmed.length < 2) {
      setNotice({ kind: 'error', text: 'El nombre debe tener al menos 2 letras.' });
      return;
    }
    setSavingName(true);
    try {
      await api.settings.update({ name: trimmed });
      await refresh();
      setNotice({ kind: 'success', text: 'Nombre del restaurante guardado.' });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos guardar el nombre.',
      });
    } finally {
      setSavingName(false);
    }
  }

  async function saveMode(next: ServiceMode) {
    setSavingMode(true);
    try {
      await api.settings.update({ serviceMode: next });
      setMode(next);
      await refresh();
      setNotice({
        kind: 'success',
        text: `Modo ${SERVICE_MODE_LABELS[next].toLowerCase()} activado.`,
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos guardar el modo.',
      });
    } finally {
      setSavingMode(false);
    }
  }

  async function saveTarget() {
    const parsed = Number(target);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 120) {
      setNotice({ kind: 'error', text: 'Usá un número entero entre 1 y 120 minutos.' });
      return;
    }
    setSavingTarget(true);
    try {
      await api.settings.update({ prepTargetMinutes: parsed });
      await refresh();
      setNotice({ kind: 'success', text: 'Objetivo de preparación guardado.' });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof ApiError ? error.message : 'No pudimos guardar el objetivo.',
      });
    } finally {
      setSavingTarget(false);
    }
  }

  return (
    <div className="page settings-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Configuración</p>
          <h1>Ajustes del local.</h1>
          <p className="page-lead">
            Apariencia de este dispositivo, modo de servicio y usuarios. Los cambios de modo se
            aplican al instante en todas las pantallas del local.
          </p>
        </div>
      </header>

      {notice && (
        <div
          className={`alert ${notice.kind === 'success' ? 'alert-success' : 'alert-error'}`}
          role="status"
        >
          {notice.kind === 'success' ? <CheckIcon size={17} /> : <AlertIcon size={17} />}
          <span>{notice.text}</span>
        </div>
      )}

      <section className="panel settings-panel">
        <div className="section-head">
          <h2>Apariencia</h2>
        </div>
        <p className="muted">Se guarda en este dispositivo.</p>
        <div className="settings-choice-grid">
          {(['light', 'dark'] as Theme[]).map((value) => (
            <button
              key={value}
              type="button"
              className={`settings-choice ${theme === value ? 'is-active' : ''}`}
              onClick={() => chooseTheme(value)}
              aria-pressed={theme === value}
            >
              <span className={`theme-swatch is-${value}`} aria-hidden="true" />
              <strong>{value === 'light' ? 'Claro' : 'Oscuro'}</strong>
              <span>{value === 'light' ? 'Fondo crema' : 'Fondo noche'}</span>
            </button>
          ))}
        </div>
      </section>

      {canConfigure && (
        <section className="panel settings-panel">
          <div className="section-head">
            <h2>Nombre del restaurante</h2>
          </div>
          <p className="muted">Es el nombre que aparece en el comprobante no fiscal.</p>
          <div className="cash-open-fields">
            <label>
              <span>Nombre del restaurante/café</span>
              <input
                value={restaurantName}
                maxLength={80}
                onChange={(event) => setRestaurantName(event.target.value)}
                placeholder="Ej.: Café Central"
              />
            </label>
            <button
              type="button"
              className="button-primary"
              onClick={() => void saveName()}
              disabled={
                savingName ||
                restaurantName.trim().length < 2 ||
                restaurantName.trim() === settings?.locationName
              }
            >
              {savingName ? 'Guardando…' : 'Guardar nombre'}
            </button>
          </div>
        </section>
      )}

      {canConfigure && (
        <section className="panel settings-panel">
          <div className="section-head">
            <h2>Modo del local</h2>
          </div>
          <p className="muted">
            {settings?.locationName ?? 'Local'} · elegí cómo trabaja el sistema en este local.
          </p>
          <div className="settings-choice-grid">
            {(['full', 'lite'] as ServiceMode[]).map((value) => (
              <button
                key={value}
                type="button"
                className={`settings-choice ${mode === value ? 'is-active' : ''}`}
                onClick={() => void saveMode(value)}
                disabled={savingMode}
                aria-pressed={mode === value}
              >
                <strong>{SERVICE_MODE_LABELS[value]}</strong>
                <span>{SERVICE_MODE_DESCRIPTIONS[value]}</span>
              </button>
            ))}
          </div>

          <div className="settings-target">
            <label htmlFor="settings-target-minutes">Objetivo de preparación</label>
            <input
              id="settings-target-minutes"
              type="number"
              min={1}
              max={120}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
            <span>min</span>
            <button
              type="button"
              className="button-small"
              onClick={() => void saveTarget()}
              disabled={savingTarget || target === String(settings?.prepTargetMinutes ?? '')}
            >
              {savingTarget ? 'Guardando…' : 'Guardar'}
            </button>
          </div>
        </section>
      )}

      {canConfigure && <PrinterSection />}

      {canConfigure && <ConnectionPanel />}

      {canSeeStaff && <StaffSection />}

      {canSeeUsers && (
        <section className="panel settings-panel">
          <div className="section-head">
            <h2>Usuarios</h2>
            <span className="section-count">{users?.length ?? 0}</span>
          </div>
          <p className="muted">
            Si alguien se olvidó su PIN, cambialo acá. El PIN viejo deja de funcionar.
          </p>
          {users === null ? (
            <div className="admin-loading">
              <span className="spinner" />
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Rol</th>
                    <th>Estado</th>
                    <th>Último login</th>
                    <th aria-label="Acciones" />
                  </tr>
                </thead>
                <tbody>
                  {users.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.name}</strong>
                      </td>
                      <td>{ROLE_LABELS[item.role]}</td>
                      <td>
                        <span className={`status-chip ${item.active ? 'status-chip-live' : ''}`}>
                          {item.active ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td>
                        {item.lastLoginAt ? item.lastLoginAt.slice(0, 16).replace('T', ' ') : '—'}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="button-small"
                          onClick={() => setPinUser(item)}
                        >
                          Cambiar PIN
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <p className="settings-foot">
        <GearIcon size={15} /> Los ajustes de cocina y modo se comparten con todo el local; el tema
        es de este dispositivo.
      </p>

      {pinUser && (
        <ResetPinModal
          user={pinUser}
          onClose={() => setPinUser(null)}
          onDone={(message) => {
            setNotice({ kind: 'success', text: message });
            void loadUsers();
          }}
        />
      )}
    </div>
  );
}
