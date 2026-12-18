# RestMai

Sistema de gestión para restaurantes, bares y cafeterías: pedidos por mesa, comandas a cocina y
barra, cobros, control de stock y dashboard del dueño. Funciona sin internet y sincroniza al
volver la conexión.

> **Estado: Fase 9 completada.** Sistema completo con dos modos de operación por local: **Completo**
> (restaurante con cocina, barra y KDS) y **Lite** (cafetería chica: pedido directo en la mesa,
> sin pantalla de cocina y cobro simple con medio de pago). Configuración con tema claro/oscuro,
> nombre del restaurante para el comprobante, menú lateral, ventas del turno con reimpresión en
> Caja y recuperación de PIN a cargo del rol programador.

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
- 5 usuarios demo con PIN y roles.
- 3 grupos de modificadores reutilizables ("Punto de cocción", "Sin ingredientes", "Extras").

Usuarios demo (el PIN se escribe en el teclado numérico del login):

| Usuario   | Rol          | PIN  |
| --------- | ------------ | ---- |
| Valentina | Dueña        | 1234 |
| Martín    | Encargado    | 2345 |
| Lucía     | Moza         | 3456 |
| Diego     | Cocina       | 4567 |
| Carolina  | Caja         | 5678 |
| Sofía     | Programadora | 9999 |

Los PIN se guardan hasheados con `scrypt` y sal individual. **Estos usuarios son solo para
desarrollo**: un local real debe crear los suyos. El archivo `data/` está ignorado por git. Para
recrear la base desde cero:

```bash
npm run db:reset
```

## Variables de entorno

Todas son opcionales en desarrollo; se leen desde un `.env` en la raíz (ver `.env.example`).

| Variable                  | Default               | Uso                                                         |
| ------------------------- | --------------------- | ----------------------------------------------------------- |
| `PORT`                    | `3001`                | Puerto de la API.                                           |
| `HOST`                    | `0.0.0.0`             | Interfaz donde escucha la API.                              |
| `DATABASE_PATH`           | `data/maiRest.db`     | Archivo SQLite.                                             |
| `JWT_SECRET`              | secreto de desarrollo | Firma de los tokens. **Obligatorio en producción.**         |
| `DEFAULT_TENANT_SLUG`     | `restmai-demo`        | Tenant que resuelve el login mientras hay un solo local.    |
| `SERVE_WEB`               | `false`               | La API sirve la web compilada (instalación del local).      |
| `LOG_LEVEL`               | `info`                | Nivel de logs estructurados de Fastify.                     |
| `RATE_LIMIT_MAX`          | `300`                 | Máximo de requests por minuto y por IP.                     |
| `LOGIN_RATE_LIMIT_MAX`    | `10`                  | Intentos de login por minuto y por IP.                      |
| `BACKUP_DIR`              | `data/backups`        | Carpeta de backups automáticos de SQLite.                   |
| `BACKUP_INTERVAL_MINUTES` | `360`                 | Cada cuántos minutos se hace la copia segura.               |
| `BACKUP_KEEP`             | `14`                  | Cuántos backups se conservan.                               |
| `VITE_API_URL`            | vacío (usa el proxy)  | URL de la API cuando la web no corre detrás del proxy Vite. |

## Scripts

| Comando                                     | Qué hace                                                          |
| ------------------------------------------- | ----------------------------------------------------------------- |
| `npm run dev:all`                           | Levanta API y web juntas (detecta `print-agent` automáticamente). |
| `npm run dev:api`                           | Solo la API, con recarga en caliente.                             |
| `npm run dev:web`                           | Solo el frontend (Vite).                                          |
| `npm run dev:agent`                         | Servicio de impresión (placeholder hasta crear `print-agent`).    |
| `npm run db:migrate`                        | Aplica las migraciones de Drizzle.                                |
| `npm run db:seed`                           | Carga/actualiza los datos demo (idempotente).                     |
| `npm run db:backup`                         | Copia segura de la base SQLite con la API de backup.              |
| `npm run user:reset-pin -- <usuario> <pin>` | Rescate: cambia el PIN sin poder entrar.                          |
| `npm run db:reset`                          | Borra la base, migra y vuelve a sembrar.                          |
| `npm run db:wipe`                           | Borra todos los datos y deja la base vacía (pide confirmación).   |
| `npm test`                                  | Tests de todos los workspaces con Vitest.                         |
| `npm run typecheck`                         | Chequeo de tipos de todos los workspaces.                         |
| `npm run lint`                              | ESLint + Prettier (solo verifica).                                |
| `npm run format`                            | Prettier sobre todo el repo.                                      |
| `npm run build`                             | Build/typecheck de todos los workspaces.                          |
| `npm run icons`                             | Regenera los íconos PNG de la PWA.                                |
| `npm run setup`                             | Migraciones + seed.                                               |
| `npm run setup:first`                       | Primer arranque real: local, dueño, mozo y mesas (sin demo).      |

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
│  │  │  ├─ auth/     # hash de PIN, JWT y guards de permisos
│  │  │  ├─ db/       # conexión, esquema, seed
│  │  │  ├─ lib/      # errores HTTP y validación con Zod
│  │  │  ├─ repositories/  # acceso a datos (usuarios, catálogo y pedidos)
│  │  │  ├─ routes/   # endpoints de auth, catálogo, salón y pedidos
│  │  │  ├─ app.ts    # app Fastify (testeable con inject)
│  │  │  └─ index.ts  # bootstrap y migraciones
│  │  └─ test/
│  └─ web/            # React + Vite + PWA
│     ├─ public/icons # íconos PNG generados
│     └─ src/
│        ├─ auth/     # contexto de sesión y login
│        ├─ components/
│        ├─ lib/      # cliente de la API y formato
│        └─ pages/    # login, salón, pedido, menú y administración
├─ packages/
│  └─ shared/         # dinero, totales, división de cuentas, permisos, Zod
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
- Esquema actual: `tenants`, `locations`, `categories`, `products`, `areas`, `tables`, `users`,
  `modifier_groups`, `modifiers`, `product_modifier_groups`, `orders`, `order_items`,
  `order_item_modifiers` y `tickets`. Las tablas de pagos, caja, stock e impresión se agregan en sus
  fases.

Los grupos de modificadores son reutilizables: se vinculan a varios productos con
`product_modifier_groups`, así "Punto de cocción" se mantiene en un solo lugar.

## API

Formato de error uniforme: `{"error": {"code": "CODIGO", "message": "Texto para el usuario"}}`.

| Método | Ruta                             | Acceso           | Descripción                                               |
| ------ | -------------------------------- | ---------------- | --------------------------------------------------------- |
| GET    | `/`                              | público          | Identifica el servicio.                                   |
| GET    | `/health`                        | público          | Estado de la API/SQLite y conteo de datos demo.           |
| GET    | `/api/auth/staff`                | público          | Personal activo para elegir en el login.                  |
| POST   | `/api/auth/login`                | público          | Login con `userId` + PIN de 4 dígitos. Devuelve JWT.      |
| GET    | `/api/auth/me`                   | autenticado      | Usuario de la sesión.                                     |
| GET    | `/api/menu`                      | `menu:read`      | Menú agrupado por categoría con modificadores.            |
| GET    | `/api/categories`                | `catalog:read`   | Categorías (incluye inactivas).                           |
| POST   | `/api/categories`                | `catalog:write`  | Crea una categoría.                                       |
| PATCH  | `/api/categories/:id`            | `catalog:write`  | Edita una categoría.                                      |
| DELETE | `/api/categories/:id`            | `catalog:write`  | Borra una categoría vacía.                                |
| GET    | `/api/products`                  | `catalog:read`   | Productos con sus grupos de modificadores.                |
| POST   | `/api/products`                  | `catalog:write`  | Crea un producto.                                         |
| PATCH  | `/api/products/:id`              | `catalog:write`  | Edita un producto.                                        |
| DELETE | `/api/products/:id`              | `catalog:write`  | Borra un producto.                                        |
| GET    | `/api/modifier-groups`           | `catalog:read`   | Grupos con sus opciones.                                  |
| POST   | `/api/modifier-groups`           | `catalog:write`  | Crea un grupo con opciones.                               |
| PATCH  | `/api/modifier-groups/:id`       | `catalog:write`  | Edita un grupo y reemplaza sus opciones.                  |
| DELETE | `/api/modifier-groups/:id`       | `catalog:write`  | Borra un grupo.                                           |
| GET    | `/api/tables`                    | `orders:read`    | Salón: áreas y mesas con el pedido abierto.               |
| POST   | `/api/areas`                     | `catalog:write`  | Crea un área del salón.                                   |
| PATCH  | `/api/areas/:id`                 | `catalog:write`  | Renombra o reordena un área.                              |
| DELETE | `/api/areas/:id`                 | `catalog:write`  | Borra un área vacía.                                      |
| POST   | `/api/tables`                    | `catalog:write`  | Crea una mesa en un área.                                 |
| PATCH  | `/api/tables/:id`                | `catalog:write`  | Edita nombre, cubiertos o área de una mesa.               |
| DELETE | `/api/tables/:id`                | `catalog:write`  | Archiva una mesa libre (los pedidos se conservan).        |
| GET    | `/api/orders/:id`                | `orders:read`    | Pedido con ítems, comandas y totales.                     |
| POST   | `/api/orders`                    | `orders:write`   | Abre una mesa (un pedido por mesa).                       |
| POST   | `/api/orders/:id/items`          | `orders:write`   | Agrega un ítem con modificadores y nota.                  |
| PATCH  | `/api/orders/:id/items/:itemId`  | `orders:write`   | Edita cantidad o nota de un ítem pendiente.               |
| DELETE | `/api/orders/:id/items/:itemId`  | `orders:write`   | Quita un ítem pendiente.                                  |
| POST   | `/api/orders/:id/send`           | `orders:write`   | Envía los pendientes: una comanda por estación.           |
| POST   | `/api/orders/:id/move`           | `orders:write`   | Mueve el pedido a otra mesa libre.                        |
| POST   | `/api/orders/:id/merge`          | `orders:write`   | Une otro pedido a este y libera la mesa origen.           |
| POST   | `/api/orders/:id/cancel`         | `orders:write`   | Cancela el pedido y libera la mesa.                       |
| GET    | `/api/orders/frequent-products`  | `orders:read`    | Productos más pedidos para el comandero.                  |
| POST   | `/api/orders/:id/request-bill`   | `orders:write`   | Marca la mesa como "pidió la cuenta".                     |
| GET    | `/api/orders/:id/bill`           | `payments:read`  | Cuenta de la mesa: ítems, pagos, propina y saldo.         |
| POST   | `/api/orders/:id/payments`       | `payments:write` | Registra un pago (efectivo, tarjeta, transferencia…).     |
| DELETE | `/api/orders/:id/payments/:pid`  | `payments:write` | Deshace un pago y reabre la mesa si hacía falta.          |
| DELETE | `/api/orders/:id`                | `sales:delete`   | Borra una venta cobrada, devuelve stock y recalcula caja. |
| GET    | `/api/cash/current`              | `cash:read`      | Sesión de caja abierta del local (o `null`).              |
| GET    | `/api/cash/sessions`             | `cash:read`      | Últimos turnos de caja con arqueos.                       |
| POST   | `/api/cash/open`                 | `cash:write`     | Abre la caja con el fondo inicial.                        |
| POST   | `/api/cash/close`                | `cash:write`     | Cierra la caja con arqueo y diferencia.                   |
| GET    | `/api/ingredients`               | `stock:read`     | Insumos con stock, mínimo y reposición sugerida.          |
| POST   | `/api/ingredients`               | `stock:write`    | Crea un insumo.                                           |
| PATCH  | `/api/ingredients/:id`           | `stock:write`    | Edita un insumo o lo desactiva.                           |
| DELETE | `/api/ingredients/:id`           | `stock:write`    | Borra un insumo sin recetas ni movimientos.               |
| GET    | `/api/ingredients/:id/movements` | `stock:read`     | Historial de stock del insumo.                            |
| POST   | `/api/ingredients/:id/movements` | `stock:write`    | Compra, ajuste, conteo físico o merma.                    |
| GET    | `/api/products/:id/recipe`       | `stock:read`     | Receta de un producto.                                    |
| PUT    | `/api/products/:id/recipe`       | `stock:write`    | Reemplaza la receta de un producto.                       |
| GET    | `/api/kitchen/board`             | `kitchen:read`   | Comandas de cocina o barra con ítems y demoras.           |
| POST   | `/api/tickets/:id/start`         | `kitchen:write`  | Toma la comanda: ítems nuevos a "en preparación".         |
| POST   | `/api/tickets/:id/ready`         | `kitchen:write`  | Marca la comanda lista y avisa al mozo.                   |
| GET    | `/api/settings`                  | autenticado      | Ajustes del local (modo, objetivo, nombre, impresora).    |
| PATCH  | `/api/settings`                  | `catalog:write`  | Edita modo, objetivo, nombre, impresora e impresión.      |
| GET    | `/api/dashboard`                 | `dashboard:read` | Ventas del día, series, ranking y alertas del local.      |
| GET    | `/api/users`                     | `users:read`     | Usuarios del tenant (solo programador).                   |
| PATCH  | `/api/users/:id/pin`             | `users:write`    | Resetea el PIN de un usuario.                             |
| POST   | `/api/orders/:id/confirm`        | `orders:write`   | Confirma el pedido: comandas o servido según modo.        |
| GET    | `/api/cash/sessions/:id/sales`   | `cash:read`      | Ventas del turno por mesa, con pagos y horas.             |
| GET    | `/api/printers`                  | `catalog:write`  | Impresoras instaladas en la PC de la API.                 |
| POST   | `/api/printers/test`             | `catalog:write`  | Imprime un ticket de prueba en la impresora elegida.      |
| POST   | `/api/orders/:id/print`          | `payments:write` | Imprime el comprobante no fiscal ESC/POS de la mesa.      |
| WS     | `/ws?token=<JWT>`                | autenticado      | Eventos en vivo del local (mesas, pedidos, cocina).       |

Las rutas privadas esperan `Authorization: Bearer <token>`. El token vence a las 12 horas y la web
lo guarda en `localStorage` para restaurar la sesión al recargar.

Respuesta de ejemplo de `/health`:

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
  "seed": { "categories": 7, "products": 20, "tables": 10, "users": 5, "modifierGroups": 3 }
}
```

## Arquitectura

- **`apps/web` (PWA):** React + Vite. Habla con la API por `/api` y escucha eventos en vivo por
  `/ws`. La capa offline guarda las escrituras en IndexedDB (Dexie) y las reenvía con
  `Idempotency-Key`, y cachea las últimas lecturas para seguir navegando sin conexión.
- **`apps/api`:** Fastify + Drizzle + SQLite. Un único proceso escritor: migraciones al arrancar,
  idempotencia de operaciones, backups periódicos con la API de backup de `better-sqlite3`.
- **`packages/shared`:** contratos Zod, tipos de la API y cálculos de dinero, divisiones de cuenta
  y stock compartidos por cliente y servidor.
- **Flujo del local:** mesa abierta → ítems → comanda por estación → pantalla de cocina → cobro
  (pagos mixtos) → cierre de caja → descuento de stock por receta → panel del dueño.

## Despliegue en un VPS

Ejemplo con Node.js 22+, nginx y systemd (sin Docker). Se asume Debian/Ubuntu.

```bash
# 1. Dependencias del sistema
sudo apt update && sudo apt install -y nginx git
# Node 22+ (nvm o nodesource) y certbot para HTTPS
sudo apt install -y certbot python3-certbot-nginx

# 2. Usuario y código
sudo useradd -r -m -d /opt/restmai restmai || true
sudo -u restmai git clone <repo> /opt/restmai
cd /opt/restmai
sudo -u restmai npm ci

# 3. Configuración de producción
sudo -u restmai cp .env.example .env
# editar .env: JWT_SECRET largo y único, NODE_ENV=production, BACKUP_DIR
sudo -u restmai npm run setup
sudo -u restmai npm run build

# 4. Servicio de la API + nginx
sudo cp deploy/restmai-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now restmai-api
sudo cp deploy/nginx.conf /etc/nginx/sites-available/restmai
sudo ln -sf /etc/nginx/sites-available/restmai /etc/nginx/sites-enabled/restmai
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d restmai.example.com
```

Notas:

- La base vive en `data/` (o donde diga `DATABASE_PATH`): ese directorio debe ser persistente y
  estar en el backup del VPS.
- El WebSocket (`/ws`) necesita el upgrade de nginx; ya está en `deploy/nginx.conf`.
- En el local, la PWA se instala desde el navegador y apunta al dominio del VPS (o a la IP local).
- `JWT_SECRET` es obligatorio con `NODE_ENV=production`: la API no arranca sin él.

## Instalación en la compu del café (Windows)

La compu del local es el servidor: corre la API + la web, y los celulares entran por Wi-Fi.

Requisitos: Windows 10/11, Node.js 22+ y la compu conectada a la misma red que los celulares.

1. Copiar el proyecto a la compu (git clone o zip descomprimido).
2. Doble clic en `scripts\instalar.cmd`. Hace todo una sola vez:
   - `npm ci` e instalación de dependencias,
   - crea `.env` con un `JWT_SECRET` nuevo y `SERVE_WEB=true`,
   - en el primer arranque pregunta nombre del restaurante/café, nombre del dueño, PIN del
     dueño con confirmación, nombre del mozo, PIN del mozo con confirmación y cantidad de mesas,
   - compila la web y crea el acceso directo **RestMai** en el escritorio.
3. Permitir Node.js en el firewall (una vez, PowerShell como administrador). En redes marcadas
   como "Pública" (lo habitual en Wi-Fi) el permiso tiene que cubrir ese perfil, o cambiá la red a
   privada:
   ```powershell
   New-NetFirewallRule -DisplayName "RestMai" -Direction Inbound -LocalPort 3001 -Protocol TCP -Action Allow -Profile Any
   # opcional: Set-NetConnectionProfile -InterfaceAlias "Wi-Fi" -NetworkCategory Private
   ```
4. Reservar una IP fija para la compu en el router (para que el QR no cambie).
5. Uso diario: doble clic en **RestMai** → abre `http://localhost:3001`. El lanzador verifica la
   API por `127.0.0.1:3001/health` (más rápido que `localhost` en Windows) y, si algo falla, deja
   la ventana visible con el mensaje.
6. Celulares: en la app, **Configuración → Conexión**, escanear el QR y entrar con el usuario y PIN.
   La sección Personal permite al dueño agregar más mozos y cambiarles el PIN.

Para actualizar: reemplazar los archivos, `npm ci`, `npm run db:migrate`, `npm run build` y volver a abrir.
La base y los backups automáticos quedan en `data/`. La API corre en una ventana minimizada
"RestMai API": para apagarla, cerrá esa ventana.

Para empezar de cero (borra todo): `npm run db:wipe` (pide escribir `BORRAR`; con `--backups`
borra también las copias) y después `npm run setup:first`.

En desarrollo, Vite escucha en la red local (`host: true`), así el celular puede probar
`http://<IP-de-la-compu>:5173` con `npm run dev:all`.

### Impresora térmica de comprobantes (Nictom IT02, 58 mm)

La impresora va conectada por USB a la compu del local (la misma que corre la API) y se instala
como cola de Windows. Los comprobantes son **no fiscales** (ESC/POS, 32 columnas, acentos en
PC850).

1. Conectá la impresora y, en PowerShell como administrador, instalala con el driver genérico
   (alcanza para mandar ESC/POS crudo):
   ```powershell
   Add-PrinterDriver -Name "Generic / Text Only"
   Add-Printer -Name "Nictom IT02" -DriverName "Generic / Text Only" -PortName "USB001"
   ```
   El puerto USB de la impresora se ve en `Get-PrinterPort` (suele ser `USB001`).
2. En la app, **Configuración → Impresora**: elegí "Nictom IT02" (al elegirla queda activada la
   impresión automática al cobrar; se puede destildar) y probá con **Imprimir prueba**.
3. Al saldar una mesa se imprime el comprobante solo con el botón **Imprimir comprobante** como
   respaldo manual. En Caja, la reimpresión también tiene botón de impresora. Si la impresora
   falla, el cobro igual queda registrado y se ofrece reintentar o bajar el **PDF**, que imprime
   únicamente el comprobante en papel de 58 mm (sin URL ni encabezados del navegador).

## Agregar un local nuevo

Hoy el alta de locales es por base de datos (no hay pantalla de administración de locales). El
modelo es multi-tenant: cada `tenants` tiene uno o más `locations`, y las mesas, usuarios y datos
cuelgan de ese local.

```sql
-- IDs UUID generados a mano (por ejemplo con crypto.randomUUID()).
INSERT INTO tenants (id, slug, name, created_at, updated_at)
VALUES ('<uuid-tenant>', 'bar-central', 'Bar Central', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));

INSERT INTO locations (id, tenant_id, name, address, prep_target_minutes, created_at, updated_at)
VALUES ('<uuid-location>', '<uuid-tenant>', 'Casa central', 'Av. Siempreviva 742', 15, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
```

Después creá áreas, mesas y usuarios para ese tenant/local (el seed demo es el mejor ejemplo:
`apps/api/src/db/seed.ts`). El login resuelve el tenant con `DEFAULT_TENANT_SLUG` mientras haya un
solo local; con varios, hace falta extender el login para elegir local (siguiente paso natural).

## Backups

- La API hace un backup al arrancar y cada `BACKUP_INTERVAL_MINUTES` (6 h por defecto) usando la API
  de backup de `better-sqlite3`, que copia de forma consistente aunque haya escrituras.
- Conserva los últimos `BACKUP_KEEP` (14 por defecto) en `BACKUP_DIR` (`data/backups`).
- Manual: `npm run db:backup`.
- Restaurar: frenar la API, reemplazar `data/maiRest.db` por el backup elegido (y borrar los
  `-wal`/`-shm` viejos), y volver a arrancar. Las migraciones pendientes se aplican solas.

## Calidad

```bash
npm run lint
npm run typecheck
npm test
```

CI (`.github/workflows/ci.yml`) corre lint, typecheck y tests en cada push/PR.

## Diagrama de fases

- **Fase 0 — Base (completada):** monorepo, SQLite, migraciones, seed, PWA, CI.
- **Fase 1 — Autenticación y catálogo (completada):** login con PIN, roles y permisos, ABM de
  categorías, productos y modificadores, menú del mozo y administración web.
- **Fase 2 — Salón, mesas y comandero (completada):** estado de mesas en vivo, apertura de mesa,
  carga de productos con modificadores y notas, envío de comandas por estación, mover/unir/liberar y
  productos frecuentes.
- **Fase 3 - Pantalla de cocina en tiempo real (completada):** KDS por estación (cocina/barra) con
  cronómetros y demoras, toma y fin de comanda, WebSocket con eventos del local, aviso al mozo y
  objetivo de preparación configurable.
- **Fase 4 - Caja y cobros (completada):** pagos mixtos por mesa, propina, división de cuenta,
  comprobante no fiscal imprimible/PDF, sesión de caja con arqueo y diferencia. La impresión
  térmica (`print-agent`) queda diferida hasta definir impresora y protocolo.
- **Fase 5 - Stock y recetas (completada):** ABM de insumos con unidad y mínimo, recetas por
  producto, descuento automático al cobrar, compras/ajustes/conteos/mermas y alerta de reposición
  según ventas de los últimos 14 días.
- **Fase 6 - Modo offline y sincronización (completada):** cola de escrituras en IndexedDB con
  Dexie, caché de lecturas, idempotencia en la API por `operation_id`, reintento al reconectar e
  indicador de estado (sin conexión / pendientes / sincronizando).
- **Fase 7 - Dashboard del dueño (completada):** ventas del día, tickets, ticket promedio, mesas
  ocupadas y tiempo de cocina; ventas por hora, comparación semanal, más vendidos y panel de
  alertas (stock, demoras, mermas y caja), mobile-first.
- **Fase 8 - Endurecimiento y despliegue (completada):** logs estructurados con redacción de
  tokens, rate limiting global y de login, backups automáticos con la API de backup de SQLite,
  test end-to-end del flujo crítico, configuración de nginx/systemd y README con despliegue,
  arquitectura y alta de locales.
- **Extra - Modos Completo/Lite, Configuración y programador (completada):** modo de servicio por
  local, pantalla Configuración con tema claro/oscuro, cobro Lite simplificado con apertura de caja
  desde el cobro, rol programador con reset de PIN y comando de rescate. Se suman el menú lateral
  con burger, el nombre del restaurante en el comprobante, las ventas del turno con detalle y
  reimpresión en Caja, y el botón Confirmar pedido.
- **Extra - Instalación en el local y personal (completada):** primer arranque guiado
  (`setup:first`), alta de mozos con PIN a cargo del dueño, QR de conexión para celulares y
  lanzador de Windows con acceso directo.

Decisiones de implementación: [`docs/decisiones.md`](docs/decisiones.md).
