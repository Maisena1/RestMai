import { useHealth } from './useHealth';

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} h ${rest} min`;
}

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date);
}

const ROADMAP = [
  {
    phase: 'Fase 0',
    title: 'Base del proyecto',
    detail: 'Monorepo, SQLite, PWA y CI',
    state: 'done',
  },
  {
    phase: 'Fase 1',
    title: 'Autenticación y catálogo',
    detail: 'Login con PIN y ABM de productos',
    state: 'next',
  },
  {
    phase: 'Fase 2',
    title: 'Salón y pedidos',
    detail: 'Mesas, comandero y comandas',
    state: 'pending',
  },
  {
    phase: 'Fase 3',
    title: 'Pantalla de cocina',
    detail: 'Tickets en tiempo real',
    state: 'pending',
  },
] as const;

export function App() {
  const { status, data, error, lastCheckedAt, refresh } = useHealth();
  const online = status === 'online';
  const loading = status === 'loading';

  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="RestMai, inicio">
          <span className="brand-mark" aria-hidden="true">
            R
          </span>
          <span className="brand-name">
            Rest<span>Mai</span>
          </span>
        </a>
        <button
          type="button"
          className={`status-pill ${online ? 'is-online' : loading ? 'is-loading' : 'is-offline'}`}
          onClick={refresh}
          title="Volver a chequear el estado"
        >
          <span className="status-dot" aria-hidden="true" />
          {online ? 'En línea' : loading ? 'Conectando…' : 'Sin conexión'}
        </button>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow">Fase 0 · Fundaciones</p>
            <h1 id="hero-title">
              Todo tu salón,
              <br />
              <em>en orden.</em>
            </h1>
            <p className="hero-lead">
              Pedidos por mesa, comandas a cocina, cobros y stock. Pensado para usarse con una mano,
              aguantar cortes de internet y no perder ni un peso.
            </p>
            <div className="hero-actions">
              <button type="button" className="button-primary" onClick={refresh}>
                Chequear sistema
              </button>
              <span className="hero-hint">La app se puede instalar desde el navegador.</span>
            </div>
          </div>

          <aside className="health-card" aria-live="polite">
            <div className="health-head">
              <span className="health-label">Estado del sistema</span>
              <span className={`health-badge ${online ? 'ok' : 'bad'}`}>
                {online ? 'Operativo' : loading ? 'Verificando' : 'Con problemas'}
              </span>
            </div>
            <p className="health-value">
              {online
                ? 'La base está lista'
                : loading
                  ? 'Levantando servicios…'
                  : 'API sin respuesta'}
            </p>
            <p className="health-error" role="status">
              {error ?? 'API, SQLite y web funcionando en conjunto.'}
            </p>
            <dl className="health-grid">
              <div>
                <dt>API</dt>
                <dd>{data ? `v${data.version}` : '—'}</dd>
              </div>
              <div>
                <dt>Base</dt>
                <dd>{data ? `${data.database.engine} · ${data.database.journalMode}` : '—'}</dd>
              </div>
              <div>
                <dt>Uptime</dt>
                <dd>{data ? formatUptime(data.uptimeSeconds) : '—'}</dd>
              </div>
              <div>
                <dt>Chequeo</dt>
                <dd>{formatTime(lastCheckedAt)}</dd>
              </div>
            </dl>
            <button type="button" className="button-ghost" onClick={refresh}>
              Actualizar ahora
            </button>
          </aside>
        </section>

        <section className="seed-section" aria-labelledby="seed-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Datos de ejemplo</p>
              <h2 id="seed-title">El local demo ya tiene menú</h2>
            </div>
            {!data?.seed && online ? (
              <code className="setup-code">npm run db:seed</code>
            ) : (
              <span className="section-note">Cargado en SQLite</span>
            )}
          </div>

          <div className="stat-grid">
            <article className="stat-card">
              <span className="stat-number">{data?.seed?.categories ?? '—'}</span>
              <span className="stat-label">categorías</span>
              <p>Entradas, principales, pastas, pizzas, postres y barra.</p>
            </article>
            <article className="stat-card accent">
              <span className="stat-number">{data?.seed?.products ?? '—'}</span>
              <span className="stat-label">productos</span>
              <p>Precios en centavos y estación asignada desde el primer día.</p>
            </article>
            <article className="stat-card">
              <span className="stat-number">{data?.seed?.tables ?? '—'}</span>
              <span className="stat-label">mesas</span>
              <p>Repartidas entre salón principal y terraza.</p>
            </article>
          </div>
        </section>

        <section className="roadmap" aria-labelledby="roadmap-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Hoja de ruta</p>
              <h2 id="roadmap-title">Lo que viene</h2>
            </div>
            <span className="section-note">Trabajamos fase por fase</span>
          </div>
          <ol className="roadmap-list">
            {ROADMAP.map((item) => (
              <li key={item.phase} className={`roadmap-item is-${item.state}`}>
                <span className="roadmap-phase">{item.phase}</span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.detail}</p>
                </div>
                <span className="roadmap-state" aria-hidden="true">
                  {item.state === 'done' ? 'Listo' : item.state === 'next' ? 'Sigue' : 'Después'}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="footer">
        <span>RestMai · Hecho para gastronomía argentina</span>
        <span className="footer-sep" aria-hidden="true">
          ·
        </span>
        <span>Funciona sin internet, sincroniza después</span>
      </footer>
    </div>
  );
}
