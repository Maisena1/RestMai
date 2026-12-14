# Decisiones de implementación

Registro de las decisiones que no estaban definidas en `PLAN.md`. Se eligió la opción más simple
que no comprometa las fases siguientes.

## D-001 — npm workspaces y nombres de paquetes

- Monorepo con npm workspaces: `apps/api`, `apps/web`, `apps/print-agent` (futuro) y
  `packages/shared`.
- Paquetes: `@restmai/api`, `@restmai/web`, `@restmai/print-agent`, `@restmai/shared`.
- No se usa pnpm/yarn. Dependencias de desarrollo comunes (TypeScript, ESLint, Prettier, Vitest)
  viven en la raíz para evitar duplicación.

## D-002 — SQLite con Drizzle y PRAGMAs al abrir

- `better-sqlite3` + Drizzle ORM, migraciones versionadas en `apps/api/drizzle/`.
- Al abrir la conexión: `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`,
  `synchronous = NORMAL`.
- El acceso a datos queda dentro de `apps/api/src/db` para poder migrar a PostgreSQL sin tocar la
  lógica de negocio.

## D-003 — Migraciones al arrancar la API

La API aplica migraciones pendientes al iniciar (además de `npm run db:migrate`). Esto evita que
un clon nuevo falle por olvidarse de migrar. El seed **no** es automático: se corre con
`npm run db:seed` o `npm run setup`, para no cargar datos demo en un local real.

## D-004 — Ubicación de la base y configuración

- Base por defecto: `data/maiRest.db` en la raíz del repo (ignorada por git).
- Override con la variable `DATABASE_PATH`.
- Puerto API `3001`, web `5173` (Vite, `strictPort`). El agente de impresión usará `4000`.
- `.env` en la raíz es opcional y se carga con la API de Node (`process.loadEnvFile`).

## D-005 — IDs UUID generados en el cliente

Todos los IDs de negocio son UUID v4 en texto. `packages/shared` expone `createId()` usando Web
Crypto/Node crypto, para que el navegador pueda crear datos offline sin esperar al servidor.

## D-006 — Fechas y dinero

- Fechas: ISO 8601 UTC en texto, con `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` como default SQL.
- Dinero: enteros en centavos. Prohibido guardar floats. `formatCents`, `sumCents`,
  `multiplyCents` y `calculateOrderTotals` viven en `packages/shared` y son la única fuente de
  verdad para el cliente y el servidor.

## D-007 — Multi-tenant desde el día uno

Todas las tablas de negocio llevan `tenant_id`. El seed crea un único tenant demo
(`RestMai Demo`). No se implementa todavía selección de tenant ni aislamiento por request; se hará
cuando exista autenticación (Fase 1).

## D-008 — Alcance del esquema en Fase 0

La Fase 0 crea solo lo necesario para el hito: `tenants`, `locations`, `categories`, `products`,
`areas` y `tables`. Las tablas de usuarios, pedidos, pagos, caja, stock, impresión y sincronización
se agregan con migraciones propias en sus fases. Así cada fase mantiene migraciones pequeñas y
revisables.

## D-009 — Dinero y completo del pedido

`calculateOrderTotals` devuelve `subtotalCents`, `discountCents`, `tipCents` y `totalCents`, con la
invariante `total = subtotal - descuento + propina`. `calculateLineTotal` suma los modificadores al
precio unitario antes de multiplicar por cantidad. `splitEvenly` reparte los centavos sobrantes de a
uno, sin perder dinero.

## D-010 — Frontend PWA

- Vite + React + `vite-plugin-pwa` (`registerType: 'autoUpdate'`).
- El service worker se genera solo en el build de producción; en desarrollo se desactiva para no
  interferir con HMR.
- Los íconos PNG se generan con `scripts/generate-icons.mjs` (sin dependencias externas) y se
  commitean en `apps/web/public/icons`.
- La UI está en español rioplatense; el código y los nombres técnicos en inglés.

## D-011 — `dev:all` y el `print-agent` futuro

`scripts/dev-all.mjs` arma la lista de procesos según exista o no `apps/print-agent/package.json`.
Cuando se cree el agente en la Fase 4 se suma solo. `npm run dev:agent` muestra un aviso y sale con
código 0 mientras el agente no exista, para no romper `dev:all` ni scripts de terceros.

## D-012 — Watcher de la API en Windows

`tsx watch` se cuelga cuando lo ejecuta `concurrently` en Windows (el proceso hijo queda vivo sin
abrir el puerto). Se usa el watcher nativo: `node --watch --import tsx src/index.ts`. Funciona con
`concurrently`, reinicia ante cambios y evita una dependencia extra.

## D-013 — Instalación de dependencias en CI

npm 11 bloquea install scripts no aprobados. Se aprobaron explícitamente `better-sqlite3` y
`esbuild` en `allowScripts` del `package.json` raíz (pinned). Sin esto, `better-sqlite3` no compila
ni descarga su binario en un clon limpio. Si se actualiza `esbuild`/`better-sqlite3` de versión, hay
que volver a aprobar con `npm install-scripts approve <pkg>`.

## D-014 — CORS en desarrollo

La API registra `@fastify/cors` con `origin: true` en esta etapa para que Vite y el futuro
`print-agent` puedan integrarse sin fricción. En la Fase 8 (despliegue) se restringe a los orígenes
del local.

## D-015 — Tests y health

- Tests de lógica de negocio en `packages/shared` (dinero, totales, división de cuentas).
- Tests de infraestructura en `apps/api`: PRAGMAs, migraciones, seed idempotente, FK y `/health`.
- El endpoint `/health` devuelve 503 si la base falla y `seed: null` si todavía no hay tablas.
- No se testea la UI en detalle en esta fase, según lo pedido.
