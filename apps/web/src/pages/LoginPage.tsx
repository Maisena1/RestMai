import { useCallback, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_LABELS, type StaffMember } from '@restmai/shared';
import { ApiError, api, checkApiHealth } from '../lib/api';
import { useAuth } from '../auth/useAuth';
import { Brand } from '../components/Brand';
import { initials } from '../lib/format';
import {
  BackspaceIcon,
  CheckIcon,
  ChevronLeftIcon,
  LockIcon,
  RefreshIcon,
} from '../components/icons';

const PIN_LENGTH = 4;

/** Mensaje concreto según lo que falló, para no culpar siempre a la conexión. */
function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'No pudimos ingresar. Probá de nuevo.';
  if (error.status === 401) return 'PIN incorrecto. Probá de nuevo.';
  if (error.status === 429)
    return 'Demasiados intentos seguidos. Esperá un minuto y probá de nuevo.';
  if (error.code === 'TIMEOUT')
    return 'El servidor tardó demasiado en responder. Revisá que la compu esté encendida.';
  if (error.code === 'NETWORK_ERROR')
    return 'No llegamos al servidor. Revisá que la compu esté encendida y en la misma red Wi-Fi.';
  return error.message;
}

/** Pantalla inicial según el rol: cocina, caja, programador o el salón. */
function homeFor(role: StaffMember['role']): string {
  if (role === 'kitchen') return '/kitchen';
  if (role === 'cashier') return '/cash';
  if (role === 'programmer') return '/settings';
  return '/tables';
}

export function LoginPage() {
  const { user, status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffState, setStaffState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [selected, setSelected] = useState<StaffMember | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shake, setShake] = useState(false);
  const [apiStatus, setApiStatus] = useState<'checking' | 'ok' | 'down'>('checking');

  const checkConnection = useCallback(async () => {
    setApiStatus('checking');
    setApiStatus((await checkApiHealth()) ? 'ok' : 'down');
  }, []);

  useEffect(() => {
    void checkConnection();
  }, [checkConnection]);

  const loadStaff = useCallback(async () => {
    setStaffState('loading');
    try {
      const list = await api.auth.staff();
      setStaff(list);
      // En un local Lite hay un solo usuario: se elige solo y solo queda el PIN.
      if (list.length === 1) setSelected(list[0]!);
      setStaffState('ready');
    } catch {
      setStaffState('error');
    }
  }, []);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const submit = useCallback(
    async (pinValue: string) => {
      if (!selected || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        await login(selected.id, pinValue);
        const fallback = homeFor(selected.role);
        const from = (location.state as { from?: string } | null)?.from ?? fallback;
        navigate(from, { replace: true });
      } catch (err) {
        setError(loginErrorMessage(err));
        setPin('');
        setShake(true);
        window.setTimeout(() => setShake(false), 450);
      } finally {
        setSubmitting(false);
      }
    },
    [selected, submitting, login, navigate, location.state],
  );

  function pressDigit(digit: string) {
    if (!selected || submitting || pin.length >= PIN_LENGTH) return;
    const next = `${pin}${digit}`;
    setPin(next);
    setError(null);
    if (next.length === PIN_LENGTH) {
      void submit(next);
    }
  }

  function pickStaff(member: StaffMember) {
    setSelected(member);
    setPin('');
    setError(null);
  }

  if (status === 'ready' && user) {
    return <Navigate to={homeFor(user.role)} replace />;
  }

  return (
    <div className="login-page">
      <section className="login-hero">
        <Brand to="/login" />
        <div className="login-hero-copy">
          <p className="eyebrow">Sistema para tu restaurante</p>
          <h1>
            Entrá y poné
            <br />
            el local <em>en marcha.</em>
          </h1>
          <p className="lead">
            Elegí tu nombre, marcá tu PIN y listo. Sin contraseñas largas ni vueltas: pensado para
            arrancar el turno en segundos.
          </p>
          <ul className="login-features">
            <li>
              <CheckIcon size={17} /> Cada rol ve lo que necesita
            </li>
            <li>
              <CheckIcon size={17} /> Comandas en vivo en cocina y barra
            </li>
            <li>
              <CheckIcon size={17} /> Modo Lite para cafeterías chicas
            </li>
            <li>
              <CheckIcon size={17} /> Administración simple para encargados
            </li>
          </ul>
          {import.meta.env.DEV && (
            <div className="demo-hint">
              <span className="demo-hint-label">Demo</span>
              <span>Valentina (dueña) 1234 · Martín (encargado) 2345 · Lucía (mozo) 3456</span>
            </div>
          )}
        </div>
        <p className="login-footnote">RestMai · Salón, cocina, caja y stock</p>
      </section>

      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-card">
          <div className="login-card-head">
            <div>
              <p className="step-label">Paso 1 de 2</p>
              <h2 id="login-title">¿Quién sos?</h2>
            </div>
            <span className="login-badge">
              <LockIcon size={15} /> Acceso con PIN
            </span>
          </div>

          <div className={`login-connection is-${apiStatus}`} role="status">
            <span className="status-dot" aria-hidden="true" />
            <span>
              {apiStatus === 'checking'
                ? 'Buscando el servidor…'
                : apiStatus === 'ok'
                  ? 'Servidor conectado'
                  : 'Sin conexión con el servidor'}
            </span>
            {apiStatus === 'down' && (
              <button type="button" className="button-small" onClick={() => void checkConnection()}>
                <RefreshIcon size={14} /> Reintentar
              </button>
            )}
          </div>

          {staffState === 'loading' && (
            <div className="staff-grid" aria-busy="true">
              {Array.from({ length: 4 }, (_, index) => (
                <div className="staff-skeleton" key={index} />
              ))}
            </div>
          )}

          {staffState === 'error' && (
            <div className="alert alert-error" role="alert">
              <span>No pudimos cargar el personal.</span>
              <button type="button" className="button-small" onClick={() => void loadStaff()}>
                <RefreshIcon size={16} /> Reintentar
              </button>
            </div>
          )}

          {staffState === 'ready' && (
            <div className="staff-grid" role="list">
              {staff.map((member) => {
                const active = selected?.id === member.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    role="listitem"
                    className={`staff-option ${active ? 'is-selected' : ''}`}
                    onClick={() => pickStaff(member)}
                    aria-pressed={active}
                  >
                    <span className="avatar" aria-hidden="true">
                      {initials(member.name)}
                    </span>
                    <span className="staff-meta">
                      <span className="staff-name">{member.name}</span>
                      <span className="staff-role">{ROLE_LABELS[member.role]}</span>
                    </span>
                    {active && (
                      <span className="staff-check" aria-hidden="true">
                        <CheckIcon size={14} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className={`pin-block ${selected ? 'is-active' : ''}`}>
            <div className="pin-head">
              {selected ? (
                <>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      setSelected(null);
                      setPin('');
                      setError(null);
                    }}
                  >
                    <ChevronLeftIcon size={16} /> Cambiar
                  </button>
                  <div className="pin-who">
                    <span className="step-label">Paso 2 de 2</span>
                    <strong>{selected.name}</strong>
                  </div>
                </>
              ) : (
                <>
                  <span className="step-label">Paso 2 de 2</span>
                  <span className="pin-placeholder-text">Elegí tu nombre para marcar el PIN</span>
                </>
              )}
            </div>

            <div className={`pin-dots ${shake ? 'is-shaking' : ''}`} aria-label="PIN ingresado">
              {Array.from({ length: PIN_LENGTH }, (_, index) => (
                <span
                  key={index}
                  className={`pin-dot ${index < pin.length ? 'is-filled' : ''} ${
                    submitting && index < pin.length ? 'is-loading' : ''
                  }`}
                />
              ))}
            </div>

            {error && (
              <p className="pin-error" role="alert">
                {error}
              </p>
            )}
            {submitting && <p className="pin-status">Verificando PIN…</p>}

            <div className="keypad" aria-label="Teclado numérico">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  className="keypad-key"
                  onClick={() => pressDigit(digit)}
                  disabled={!selected || submitting}
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                className="keypad-key keypad-action"
                onClick={() => setPin('')}
                disabled={!selected || submitting || pin.length === 0}
                aria-label="Borrar todo"
              >
                C
              </button>
              <button
                type="button"
                className="keypad-key"
                onClick={() => pressDigit('0')}
                disabled={!selected || submitting}
              >
                0
              </button>
              <button
                type="button"
                className="keypad-key keypad-action"
                onClick={() => setPin(pin.slice(0, -1))}
                disabled={!selected || submitting || pin.length === 0}
                aria-label="Borrar último dígito"
              >
                <BackspaceIcon size={22} />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
