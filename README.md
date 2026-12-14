# RestMai

Sistema de gestión para restaurantes, bares y cafeterías: pedidos por mesa, comandas a cocina y
barra, cobros, control de stock y dashboard del dueño. Funciona sin internet y sincroniza al
volver la conexión.

> **Estado: Fase 0 completada.** Monorepo, base SQLite con migraciones y seed, web PWA, API con
> `/health`, tests y CI. El servicio de impresión llega en la Fase 4.

## Stack

| Capa          | Tecnología                                                        |
| ------------- | ----------------------------------------------------------------- |
| Monorepo      | npm workspaces (`apps/*`, `packages/*`)                           |
| API           | Node.js + TypeScript + Fastify                                    |
| Base de datos | SQLite + `better-sqlite3` + Drizzle ORM (migraciones versionadas) |
| Web           | React + Vite + TypeScript, PWA instalable                         |
| Validación    | Zod en `packages/shared`                                          |
| Tests         | Vitest                                                            |

No requiere Docker ni un servidor de base de datos: SQLite es un archivo local.

## Requisitos

- Node.js **22.12 o superior** (probado con Node 24).
- npm **10 o superior** (usar siempre `npm`; el proyecto no usa pnpm ni yarn).

## Puesta en marcha

```bash
npm install
npm run setup      # aplica migraciones y carga los datos demo
npm run dev:all    # levanta API + web (y print-agent cuando exista)
```

Servicios:

- Web: <http://localhost:5173>
- API: <http://localhost:3001>
- Health: <http://localhost:3001/health> (también disponible vía proxy en <http://localhost:5173/health>)

Para probar la PWA instalable: `npm run build --workspace @restmai/web` y luego
`npm run preview --workspace @restmai/web`. El service worker solo se genera en el build de
producción.

### Datos demo

`npm run setup` crea `data/maiRest.db` con:

- 1 local demo ("RestMai Demo" — "Casa Central").
- 7 categorías y 20 productos con precio en centavos y estación (cocina/barra).
- 2 áreas (salón principal y terraza) y 10 mesas.

El archivo `data/` está ignorado por git. Para recrear la base desde cero:

```bash
npm run db:reset
```

## Scripts

| Comando              | Qué hace                                                          |
| -------------------- | ----------------------------------------------------------------- |
| `npm run dev:all`    | Levanta API y web juntas (detecta `print-agent` automáticamente). |
| `npm run dev:api`    | Solo la API, con recarga en caliente.                             |
| `npm run dev:web`    | Solo el frontend (Vite).                                          |
| `npm run dev:agent`  | Servicio de impresión (placeholder hasta la Fase 4).              |
| `npm run db:migrate` | Aplica las migraciones de Drizzle.                                |
| `npm run db:seed`    | Carga/actualiza los datos demo (idempotente).                     |
| `npm run db:reset`   | Borra la base, migra y vuelve a sembrar.                          |
| `npm test`           | Tests de todos los workspaces con Vitest.                         |
| `npm run typecheck`  | Chequeo de tipos de todos los workspaces.                         |
| `npm run lint`       | ESLint + Prettier (solo verifica).                                |
| `npm run format`     | Prettier sobre todo el repo.                                      |
| `npm run build`      | Build/typecheck de todos los workspaces.                          |
| `npm run icons`      | Regenera los íconos PNG de la PWA.                                |
| `npm run setup`      | Migraciones + seed.                                               |

### `dev:all`

Usa `concurrently` con prefijos y colores (`[api]`, `[web]`, y `[agent]` cuando exista). Si un
proceso falla, se detienen los demás para no dejar procesos huérfanos.

El `print-agent` no existía en la Fase 0: `scripts/dev-all.mjs` lo detecta por la existencia de
`apps/print-agent/package.json`, así que se suma solo cuando se cree, sin tocar el script.

## Estructura

```
.
├─ apps/
│  ├─ api/            # Fastify + Drizzle + SQLite
│  │  ├─ drizzle/     # Migraciones versionadas generadas por drizzle-kit
│  │  ├─ src/
│  │  │  ├─ db/       # conexión, esquema, seed
│  │  │  ├─ app.ts    # app Fastify (testeable con inject)
│  │  │  └─ index.ts  # bootstrap y migraciones
│  │  └─ test/
│  └─ web/            # React + Vite + PWA
│     ├─ public/icons # íconos PNG generados
│     └─ src/
├─ packages/
│  └─ shared/         # dinero, totales, división de cuentas, Zod
├─ scripts/           # dev:all, dev:agent, generador de íconos
├─ data/              # base SQLite local (ignorada por git)
└─ docs/decisiones.md
```

## Base de datos

- Archivo por defecto: `data/maiRest.db` (override con `DATABASE_PATH`).
- Al abrir: `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`.
- IDs UUID como texto, fechas ISO 8601 UTC como texto, dinero en **centavos enteros**.
- Migraciones versionadas en `apps/api/drizzle/` (se aplican al arrancar la API y con
  `npm run db:migrate`).
- Un solo proceso de la API escribe la base.
- En Fase 0 el esquema incluye `tenants`, `locations`, `categories`, `products`, `areas` y
  `tables`. Las tablas de pedidos, caja, stock y sincronización se agregan en sus fases.

## API

| Método | Ruta      | Descripción                                     |
| ------ | --------- | ----------------------------------------------- |
| GET    | `/`       | Identifica el servicio.                         |
| GET    | `/health` | Estado de la API/SQLite y conteo de datos demo. |

Respuesta de ejemplo:

```json
{
  "status": "ok",
  "service": "restmai-api",
  "version": "0.1.0",
  "uptimeSeconds": 42,
  "timestamp": "2026-12-14T04:00:00.000Z",
  "database": {
    "status": "ok",
    "engine": "sqlite",
    "journalMode": "wal",
    "foreignKeys": true
  },
  "seed": { "categories": 7, "products": 20, "tables": 10 }
}
```

## Calidad

```bash
npm run lint
npm run typecheck
npm test
```

CI (`.github/workflows/ci.yml`) corre lint, typecheck y tests en cada push/PR.

## Diagrama de fases

- **Fase 0 — Base (completada):** monorepo, SQLite, migraciones, seed, PWA, CI.
- **Fase 1:** autenticación con PIN, roles y catálogo.
- **Fase 2:** salón, mesas y comandero.
- **Fase 3:** pantalla de cocina (KDS) en tiempo real.
- **Fase 4:** caja, cobros e impresión **no fiscal**.
- **Fase 5:** stock y recetas.
- **Fase 6:** modo offline y sincronización.
- **Fase 7:** dashboard del dueño.
- **Fase 8:** endurecimiento y despliegue.

Decisiones de implementación: [`docs/decisiones.md`](docs/decisiones.md).
