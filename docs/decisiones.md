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

## D-016 — Login con PIN y JWT

- El PIN de 4 dígitos se guarda **hasheado con `scrypt`** (sal aleatoria por usuario, comparación en
  tiempo constante). Nunca se guarda ni se devuelve el PIN en claro.
- Un PIN corto no es un secreto fuerte: se acepta porque el login es rápido para mozos y la API
  corre en la red del local. Si el sistema se expone a internet, hay que sumar rate limiting y
  segundo factor antes de la Fase 8.
- La sesión usa un **JWT de 12 horas** firmado con `JWT_SECRET`. La web lo guarda en
  `localStorage` y lo valida al recargar con `/api/auth/me`.
- El rol viaja dentro del token, pero la API igual lo verifica contra la matriz de permisos en cada
  request. Los permisos no se leen del cliente.
- `DEFAULT_TENANT_SLUG=restmai-demo` resuelve el tenant del login mientras haya un solo local. El
  listado de personal es público (nombre y rol), porque el mozo elige su nombre antes de
  autenticarse.

## D-017 — Matriz de permisos compartida

- `packages/shared/src/permissions.ts` define los permisos (`catalog:read`, `catalog:write`,
  `menu:read`) y qué rol los tiene. La misma función decide el guard de la API y qué pestañas
  muestra la web, así no se contradicen.
- Dueño y encargado administran el catálogo; mozo, cocina y caja solo leen el menú. La caja no
  recibe permisos de catálogo para evitar que edite precios desde el mostrador.

## D-018 — Modificadores reutilizables N:N

- `modifier_groups` + `modifiers` se crean una vez y se asignan a varios productos mediante
  `product_modifier_groups`. Editar un grupo impacta en todos los productos que lo usan.
- Un producto no guarda copias de sus opciones: el precio del modificador se suma al del producto
  recién al armar el pedido (Fase 2), con `calculateLineTotal` de `packages/shared`.
- Al editar un grupo desde la API se reemplazan sus opciones en una transacción (`delete` +
  `insert`). Las opciones no se versionan todavía porque no hay pedidos históricos que dependan de
  ellas; en la Fase 2 se resolverá guardando el snapshot en el ítem del pedido.

## D-019 — Reglas de borrado del catálogo

- No se usa borrado lógico en esta fase: categorías, productos y grupos se eliminan de verdad.
- Una categoría con productos no se puede borrar (409 `CATEGORY_IN_USE`): la web pide mover o
  desactivar los productos primero.
- Para sacar algo del menú sin perder el registro se usa `active = false`, que lo oculta del menú
  del mozo pero lo mantiene en administración.
- Nombres de categoría y grupo son únicos por tenant (índice único); el error se devuelve como 409
  `DUPLICATE_NAME`.

## D-020 — Contrato de errores de la API

- Todas las respuestas de error tienen la forma
  `{ "error": { "code": "...", "message": "...", "details": [...] } }`.
- Los mensajes están en español rioplatense y son aptos para mostrar directo en la UI; el `code`
  es estable para que el cliente decida qué hacer.
- La validación con Zod devuelve 400 `VALIDATION_ERROR` con la lista de campos inválidos.

## D-021 — Modelo de pedidos y comandas

- Un **pedido** (`orders`) representa una mesa ocupada. El estado `open` es el único editable;
  `closed`, `cancelled` y `merged` son finales. Un índice parcial único garantiza **un solo pedido
  abierto por mesa** (`orders_open_table_unique`).
- Los ítems (`order_items`) guardan el **nombre, el precio base, el precio unitario y la estación**
  del producto como snapshot. Si mañana cambia el precio o la estación en el catálogo, el pedido
  histórico no se altera (D-018).
- Los modificadores elegidos se copian a `order_item_modifiers` con nombre de grupo, nombre de
  opción y precio. El precio unitario del ítem es `precio base + suma de modificadores`; el total de
  la mesa se calcula sumando ítems no cancelados, siempre en centavos enteros.
- Los ítems nacen en estado `pending` y sin comanda. Editar cantidad o nota, y quitar ítems, solo se
  permite mientras siguen pendientes. Una vez enviados quedan bloqueados (se ajustan en Fase 3 con
  la cocina, no borrando historia).
- **Enviar a cocina** agrupa los ítems pendientes por estación (`kitchen` / `bar`) y crea una
  **comanda** (`tickets`) por estación, numerada por pedido (1, 2, 3…). Los ítems pasan a estado
  `new` y quedan ligados a su comanda. El envío es idempotente en el sentido de que no hay nada
  pendiente, devuelve 400 `NO_PENDING_ITEMS`.

## D-022 — Mover, unir y liberar mesas

- **Mover** reasigna el pedido y sus comandas a una mesa libre; la mesa anterior queda libre. No se
  permite mover a la misma mesa (400 `SAME_TABLE`) ni a una ocupada (409 `TABLE_OCCUPIED`).
- **Unir** vuelca los ítems y comandas del pedido origen al pedido destino, renumera las comandas
  para mantener la secuencia del destino y marca el origen como `merged`. La mesa de origen queda
  libre. Un pedido no se puede unir consigo mismo.
- **Liberar mesa** cancela el pedido completo (ítems y comandas en `cancelled`) y libera la mesa.
  Es la única forma de descartar un pedido en esta fase, porque todavía no existe el cobro (Fase 4).
- Los cambios de mesa se hacen en una transacción corta; el estado `tables.status` se mantiene
  sincronizado con el pedido abierto para que el salón se pinte sin joins costosos.

## D-023 — Productos frecuentes

- `GET /api/orders/frequent-products` devuelve los productos más pedidos del tenant, ordenados por
  cantidad acumulada (solo ítems no cancelados y productos activos). Se usa como acceso rápido en el
  comandero.
- No es un ranking histórico complejo: con pocos datos es una consulta directa sobre
  `order_items`. Cuando haya volumen, se puede materializar en una tabla agregada sin cambiar el
  contrato.

## D-024 - Tiempo real con WebSocket

- Canal `GET /ws?token=<JWT>`: el navegador no puede mandar headers en un WebSocket, así que el JWT
  viaja como query param y se valida con el mismo secreto que la API.
- Hub en memoria, aislado por tenant. La API es un único proceso escritor, así que no hace falta un
  bus externo; si se escala a varios procesos se reemplaza por pub/sub sin cambiar el contrato.
- Eventos: `tables.updated`, `order.updated`, `kitchen.updated`, `cash.updated` y `ticket.ready`.
  Son avisos: el cliente refresca por HTTP. La excepción es `ticket.ready`, que lleva lo mínimo
  para mostrar el aviso sin pedir nada más.
- Heartbeat ping/pong cada 30 s; la web reconecta con backoff exponencial (máximo 15 s).

## D-025 - Pantalla de cocina (KDS)

- `GET /api/kitchen/board?station=kitchen|bar` lista las comandas `pending`, `in_progress` y `ready`
  de pedidos abiertos, ordenadas por hora de envío.
- Las acciones son a nivel comanda: `POST /api/tickets/:id/start` pasa los ítems `new` a `preparing`
  y la comanda a `in_progress`; `POST /api/tickets/:id/ready` pasa los ítems activos a `ready` y la
  comanda a `ready` con `ready_at`.
- Son idempotentes: repetir una acción no duplica avisos ni falla. Empezar una comanda ya lista
  devuelve 409 `TICKET_ALREADY_READY`.
- Las comandas listas quedan visibles hasta que el pedido se cierra o cancela; la pantalla permite
  ocultarlas.

## D-026 - Objetivo de preparación y mesas demoradas

- `locations.prep_target_minutes` (default 15) se edita con `PATCH /api/settings` (permiso
  `catalog:write`). Aplica a todo el local: por ahora no hay objetivo por estación ni por producto.
- La demora se deriva al leer: una mesa con alguna comanda `pending`/`in_progress` que superó el
  objetivo se muestra `delayed` en el salón. No hay job en segundo plano ni se persiste el estado.
- Permisos nuevos: `kitchen:read` y `kitchen:write`. Owner, manager, cocina y caja pueden leer;
  owner, manager y cocina operan. El mozo no opera la cocina: recibe el aviso.

## D-027 - Aviso de comanda lista

- Cuando cocina o barra marca una comanda lista se emite `ticket.ready` con mesa, número, estación e
  ítems. La web muestra un toast global a los roles que toman pedidos (`canTakeOrders`) con enlace
  al pedido.
- No se persiste una bandeja de notificaciones: si el mozo no está conectado, ve el estado `ready`
  al abrir el pedido. Una bandeja persistente puede sumarse sin cambiar el modelo.

## D-028 - Cobros por mesa

- Los pagos se acumulan contra el total de la mesa (sin descuentos en esta fase). La mesa se cierra
  automáticamente cuando la suma de pagos cubre el total y la tabla vuelve a estar libre.
- Un pago no puede superar lo que falta cobrar (`PAYMENT_EXCEEDS_DUE`). El vuelto se maneja fuera
  del sistema: la UI sugiere montos exactos y divisiones.
- La propina se guarda por pago pero no cubre la cuenta: es un extra sobre el total.
- Deshacer un pago de una mesa ya cerrada la reabre, salvo que la mesa tenga otro pedido abierto.
- Una mesa con pagos registrados no se puede cancelar: primero hay que deshacer los pagos.

## D-029 - Sesión de caja y arqueo

- Una sola sesión abierta por local (índice único parcial). Cobrar exige una caja abierta.
- Al cerrar se calcula el efectivo esperado = fondo inicial + ventas en efectivo + propinas en
  efectivo. La diferencia es `contado - esperado`; se guarda junto con el arqueo y una nota.
- Las ventas con tarjeta, transferencia, QR u otros métodos se registran igual, pero no inflan el
  efectivo esperado.

## D-030 - Permisos de caja y cobros

- `payments:write` y `cash:write`: dueño, encargado y caja. `payments:read`: además el mozo (puede
  ver la cuenta, no cobrar). `cash:read`: dueño, encargado y caja. Cocina no accede a la caja.
- El mozo sigue pudiendo marcar "pedir cuenta"; el cobro lo hace caja o un encargado.

## D-031 - Comprobante no fiscal

- El comprobante se imprime desde el navegador (Imprimir / Guardar como PDF) con estilos de
  impresión dedicados: título "Comprobante NO fiscal", ítems, pagos, propina y leyenda
  "No válido como factura".
- La impresora térmica y el `print-agent` quedan pendientes de definir marca, modelo, conexión y
  protocolo con el usuario. Mientras tanto, PDF cubre la necesidad de comprobante.
- Decisión del usuario (Fase 4): seguir solo con PDF por ahora. El `print-agent` se retomará
  cuando haya impresora y manual de protocolo.

## D-032 - Pedir la cuenta

- `POST /api/orders/:id/request-bill` marca la mesa `bill_requested` y avisa por WebSocket. Se
  libera al cobrar la mesa o al cancelar el pedido.

## D-033 - Stock en unidades enteras

- Cada insumo define su unidad: `unit`, `g` o `ml`. Todas las cantidades de stock son enteras en
  esa unidad (nunca floats) y los costos se guardan en centavos.
- La UI muestra la unidad al lado de cada número para evitar confusiones.

## D-034 - Modelo de stock

- `ingredients.stock_qty` es el saldo actual. `stock_movements` es el audit log de cada cambio:
  `purchase` (compra), `adjustment` (ajuste manual con signo), `count` (conteo físico), `waste`
  (merma) y `sale` (venta).
- Un conteo fija el saldo a lo contado y registra la diferencia como movimiento. La merma total se
  lee de los movimientos `waste` más las diferencias negativas de los conteos.
- Borrar un insumo solo se permite si no tiene recetas ni movimientos; si tiene movimientos se
  desactiva.

## D-035 - Descuento automático por venta

- Al cobrar por completo una mesa se descuenta, en la misma transacción, la receta de cada ítem no
  cancelado multiplicada por su cantidad.
- Un índice único por pedido e insumo impide descontar dos veces. Si se deshace el cobro y la mesa
  se reabre, el stock se devuelve y los movimientos de venta se eliminan; al volver a cobrar se
  descuenta de nuevo una sola vez.

## D-036 - Reposición sugerida

- Promedio diario de consumo de los últimos 14 días × 7 días de cobertura, menos el stock actual.
  Si eso no alcanza, se completa al menos el stock mínimo. Solo se muestra para insumos con stock
  bajo (`stock <= mínimo`, con mínimo mayor a cero).

## D-037 - Permisos de stock

- `stock:read` y `stock:write`: dueño y encargado. Cocina y caja pueden leer el stock; el mozo no
  accede. La receta se edita desde la pantalla de Stock, no desde el catálogo.

## D-038 - Idempotencia de la cola offline

- Cada escritura del cliente lleva `Idempotency-Key: <operation_id>` (UUID generado en el navegador).
- La API guarda la clave por tenant en `idempotency_keys` junto con el estado y el cuerpo de la
  respuesta exitosa. Un reenvío con la misma clave devuelve exactamente la misma respuesta sin
  volver a ejecutar el trabajo.
- Si la operación falla (4xx/5xx) se libera la clave para poder corregir y reintentar. Una reserva
  sin respuesta de más de 60 s se considera abandonada.

## D-039 - Outbox en IndexedDB con Dexie

- Toda escritura que no llega al servidor se guarda en la cola `outbox` de IndexedDB, en orden de
  creación, con `operationId`, método, ruta, cuerpo y etiqueta.
- Se reintenta al volver la conexión y cada 30 s mientras haya pendientes. Un rechazo del servidor
  (4xx no reintentable) queda marcado como error y no se reintenta solo; los 5xx y los fallos de red
  sí.
- Las lecturas exitosas se guardan como snapshots por ruta: si la API no responde, la pantalla usa
  el último dato conocido (por ejemplo, la sesión del usuario o el menú).

## D-040 - Resolución de conflictos

- Cobros y caja: el servidor gana. El reenvío de un pago o cierre devuelve la respuesta original; sin
  la clave, el servidor responde 409 si la operación ya no aplica.
- Pedidos: se mergean por ítem porque las operaciones (agregar, editar, quitar) son aditivas sobre
  el mismo pedido; los dos mozos ven sus aportes.
- Limitación de esta fase: abrir una mesa nueva requiere conexión, porque el ID del pedido nace en
  el servidor. A mitad de un pedido, todo se puede seguir cargando offline.

## D-041 - Caché de la PWA

- El service worker precachea el shell de la app (HTML, JS, CSS, íconos). Los datos de la API se
  cachean en IndexedDB y no en el service worker, para no servir respuestas viejas de escrituras.
- El indicador de la barra muestra "Sin conexión", "N en cola" o "Sincronizando…" según el estado.

## D-042 - Rango del dashboard

- El navegador calcula el día local y manda `from`, `to` (ISO UTC) y `tzOffsetMinutes`. El servidor
  agrega pagos por `paid_at` y pedidos cerrados por `closed_at`.
- Las ventas del panel son la suma de pagos, así que coinciden con la caja. Los tickets son pedidos
  distintos con pagos; el ticket promedio es ventas / tickets (redondeado al centavo).
- La ocupación de mesas es del momento actual, no del rango.

## D-043 - Métricas del dashboard

- Ventas por hora: 24 buckets en la hora local del navegador que pidió el resumen.
- Comparación: mismos `from`/`to` corridos 7 días, con variación porcentual de un decimal (o null si
  no hubo ventas comparables).
- Tiempo promedio de cocina: `ready_at - sent_at` de las comandas enviadas en el rango y ya listas.
- Más vendidos: ítems no cancelados de pedidos cerrados en el rango, por cantidad.

## D-044 - Alertas del dashboard

- Stock bajo: misma regla y sugerencia que la pantalla de Stock.
- Mesas demoradas: comandas `pending`/`in_progress` de pedidos abiertos que superaron el objetivo
  del local (la misma regla que pinta el salón).
- Merma anómala: en 7 días la merma supera el 15% de lo consumido (ventas + merma) del insumo.
- Diferencias de caja: sesiones cerradas en 7 días con diferencia distinta de cero.

## D-045 - Permiso del panel

- `dashboard:read` solo para dueño y encargado. El resto de los roles entra al salón o a su
  pantalla habitual.

## D-046 - Rate limiting

- Límite global de 300 requests por minuto por IP y 10 intentos de login por minuto por IP,
  configurables con `RATE_LIMIT_MAX` y `LOGIN_RATE_LIMIT_MAX`.
- Se aplica en la API (Fastify), no en nginx, para que valga igual detrás de un proxy o en la red
  local.

## D-047 - Backups automáticos

- Se usa la API de backup de `better-sqlite3` (`sqlite.backup`), nunca una copia del archivo en
  caliente: la copia es consistente incluso con WAL y escrituras en curso.
- Corre al arrancar la API y cada `BACKUP_INTERVAL_MINUTES` (6 h), conserva los últimos
  `BACKUP_KEEP` (14) y también se puede disparar a mano con `npm run db:backup`.
- Para restaurar: frenar la API, reemplazar `data/maiRest.db` por el backup, borrar `-wal`/`-shm`
  viejos y arrancar (las migraciones pendientes se aplican solas).

## D-048 - Despliegue sin Docker

- nginx sirve la PWA compilada (`apps/web/dist`), proxya `/api` y `/health` a la API y hace el
  upgrade del WebSocket en `/ws`. La API corre como servicio systemd con `.env` propio.
- HTTPS con certbot. La base SQLite y los backups viven en `data/` (volumen persistente).
- `JWT_SECRET` es obligatorio con `NODE_ENV=production`: la API no arranca sin él.
- Los archivos de referencia están en `deploy/` (`restmai-api.service` y `nginx.conf`).

## D-049 - Tests end-to-end

- `apps/api/test/e2e.test.ts` recorre el flujo crítico por HTTP con `inject`: pedido, comanda de
  cocina, cobro en dos medios, reenvío idempotente del mismo pago, cierre de caja y panel.
- El flujo offline se cubre con los tests de la outbox en `apps/web/test/offline.test.ts` y la
  idempotencia en `apps/api/test/idempotency.test.ts`.
- No hay E2E de navegador (Playwright) en esta entrega: no hay navegador disponible en el entorno y
  el valor está en la lógica, no en el render.

## D-050 - Modo de servicio por local

- `locations.service_mode` (`full` | `lite`, default `full`) se cambia desde Configuración
  (`PATCH /api/settings`, permiso `catalog:write`).
- **Lite** oculta la cocina y las comandas en la web: los productos se cargan directo en la mesa y
  los ítems quedan pendientes hasta el cobro. La API no cambia su modelo: sigue habiendo
  pedidos, ítems y pagos; simplemente no se envían comandas a estaciones.
- Stock, caja, panel, administración y configuración siguen disponibles en Lite.
- La ruta `/kitchen` redirige al salón cuando el local es Lite.

## D-051 - Configuración y tema

- Nueva pantalla `/settings` para todos los usuarios: apariencia, modo del local y usuarios según
  permisos.
- El tema Claro/Oscuro es por dispositivo (`localStorage` + `data-theme` en `<html>` con variables
  CSS), se aplica antes del primer render y no toca la base.
- El objetivo de preparación sigue estando también en la barra del KDS para operarlo rápido.

## D-052 - Rol programador y recuperación de PIN

- `programmer` solo tiene `users:read` y `users:write`: lista usuarios y resetea PINs desde
  Configuración. No crea usuarios, no cambia roles ni estados.
- El PIN nuevo se hashea con scrypt y sal individual; el anterior deja de funcionar. Los tokens ya
  emitidos siguen válidos hasta su vencimiento (12 h).
- Para el caso extremo (nadie puede entrar) hay un comando en el servidor:
  `npm run user:reset-pin -- <usuario|id> <pin>`.

## D-053 - Cobro en modo Lite

- El panel de cobro Lite muestra el monto total precargado y los medios Efectivo/Tarjeta/
  Transferencia; sin propina, división de cuenta ni referencia.
- Si la API responde `CASH_SESSION_CLOSED`, se ofrece abrir una caja nueva con un fondo inicial y
  reintentar el cobro automáticamente. El mismo aviso aplica al modo Completo.
- El comprobante no fiscal es el mismo en los dos modos.

## D-054 - Tema oscuro con tokens semánticos

- Los colores de superficie y texto salen de variables: `--field-bg`, `--card-bg`, `--topbar-bg`,
  `--topbar-border`, `--on-accent`, `--paper`/`--paper-ink`. El tema oscuro solo redefine las
  variables, no cada componente.
- El comprobante queda siempre blanco con texto negro (`--paper`): es papel/PDF, también en modo
  oscuro.
- Un test (`apps/web/test/theme.test.ts`) falla si vuelve a aparecer un `background: #fff` o un
  texto negro fijo fuera de los bloques de tema y del comprobante.

## D-055 - Navegación lateral con burger

- La barra superior queda con burger, marca, indicador offline y avatar. El menú se abre como
  drawer lateral con backdrop, se cierra al navegar o con Escape.
- El mismo drawer se usa en celular y escritorio: una sola navegación para mantener.
- Usuario, rol y cerrar sesión viven al pie del drawer.

## D-056 - Nombre del restaurante

- Configuración permite editar el nombre del local (`PATCH /api/settings` con `name`) y se guarda en
  `locations.name`.
- El comprobante no fiscal usa `BillSummary.locationName`, el nombre configurado, no la marca
  "RestMai". La marca del producto en la barra y el login no cambian.

## D-057 - Ventas del turno y reimpresión

- `GET /api/cash/sessions/:id/sales` (permiso `cash:read`) agrupa los pagos de un turno por mesa con
  hora del último pago, medios usados, propina y pagos individuales.
- En Caja cada mesa se puede ampliar para ver ítems de la cuenta, pagos y reimprimir el comprobante.
- La reimpresión reutiliza el componente `Receipt` y la cuenta actual del pedido; como la mesa se
  cierra al cobrarse, coincide con el comprobante original.
- El historial de turnos permite ver las ventas de cualquier turno cerrado.

## D-058 - Confirmar pedido

- `POST /api/orders/:id/confirm` decide según el modo del local:
  - **Completo:** reutiliza el envío a cocina/barra y genera las comandas por estación.
  - **Lite:** marca los ítems pendientes como `delivered` (servidos en la mesa) sin tickets ni
    estaciones.
- En Lite los ítems confirmados se listan aparte, sin acciones de edición; se pueden agregar rondas
  nuevas a la misma mesa.
- Confirmar sin ítems pendientes devuelve 409 `NO_PENDING_ITEMS` (no duplica nada).

## D-059 - Primer arranque real

- `npm run setup:first` corre solo sobre una base vacía: crea tenant, local, dueño, mozo opcional y
  las mesas del salón (sin datos demo). Valida PIN de 4 dígitos con confirmación.
- Escribe `DEFAULT_TENANT_SLUG` en `.env` con el slug del nombre del restaurante para que el login
  resuelva el tenant sin configurar nada a mano.
- Si ya hay datos instalados, aborta y sugiere backup + base nueva.

## D-060 - Personal del local

- `staff:read` / `staff:write` para dueño y encargado: pueden crear mozos, cocina o caja, cambiarles
  el PIN y activarlos/desactivarlos.
- Los endpoints `/api/staff` solo tocan roles `waiter`, `kitchen` y `cashier`: la cuenta del dueño y
  la del programador quedan fuera (el programador las administra por `/api/users`).
- El rol programador sigue siendo la vía de recuperación cuando nadie puede entrar.

## D-061 - Conexión por QR

- `GET /api/system/network` devuelve las IPv4 no internas del servidor y el puerto de la API.
- La web arma `http://<ip>:<puerto actual>` y genera el QR en el navegador (`qrcode.react`), sin
  servicios externos. El QR solo contiene la URL: nunca usuario ni PIN.
- Se priorizan direcciones privadas y se puede elegir la interfaz si hay varias.

## D-062 - Servicio local y lanzador

- `SERVE_WEB=true` hace que la API sirva la web compilada (`apps/web/dist`) con fallback de SPA: un
  solo proceso en el puerto 3001 para toda la instalación del local.
- En Windows: `scripts\instalar.cmd` instala, configura y crea el acceso directo; `start-restmai.cmd`
  arranca la API minimizada si no está corriendo, espera `/health` y abre el navegador.
- No se usa Electron ni un .exe único por ahora: el lanzador cumple "abrir y listo" sin sumar
  ~150 MB ni un rebuild de dependencias nativas.

## D-063 - Borrado total de datos

- `npm run db:wipe` borra el archivo SQLite (con `-wal`/`-shm`), vuelve a migrar vacío y deja el
  sistema listo para `setup:first`. Pide escribir `BORRAR`; `--yes` lo saltea y `--backups` borra
  además `data/backups`.
- No toca `.env` (el `DEFAULT_TENANT_SLUG` se reescribe al volver a inicializar).
- `db:reset` sigue existiendo para desarrollo: borra y vuelve a sembrar los datos demo.

## D-064 - Vite accesible desde el celular

- `server.host: true` en `vite.config.ts`: el servidor de desarrollo escucha en la red local para
  poder probar desde el celular con `http://<IP>:5173`.
- En la instalación del local no se usa Vite: la API sirve la web compilada en el puerto 3001.
- Si el celular no conecta: misma Wi-Fi, firewall con Node permitido (el perfil de la red puede ser
  Público) y router sin aislación de clientes.

## D-065 - Login en el celular y cola offline

- Las llamadas de `/auth` nunca se encolan en la outbox: el PIN de login no se guarda en
  IndexedDB. Al iniciar la app se descartan operaciones de auth que hayan quedado de versiones
  anteriores.
- La pantalla de login muestra el error real: PIN incorrecto (401), demasiados intentos (429),
  timeout o sin conexión, en vez de un mensaje genérico.
- Indicador de conexión con el servidor en el login (`GET /health`) y botón para reintentar.
- El timeout de las llamadas usa un `AbortController` propio en lugar de `AbortSignal.timeout`,
  que no existe en navegadores móviles viejos.

## D-066 - El mozo puede cobrar

- El rol mozo suma `payments:write`, `cash:read` y `cash:write`: puede cobrar la mesa, abrir la
  caja cuando está cerrada y cerrarla al final del turno.
- Esto reemplaza la parte de D-030 que decía que el cobro lo hacía solo caja o un encargado. En un
  café chico el mozo suele ser la única persona en el mostrador.
- La pantalla del pedido en modo Lite muestra un aviso: no hay comandas, "Confirmar pedido" deja
  los ítems servidos en la mesa.

## D-067 - Impresión de comprobantes no fiscales (Nictom IT02)

- La IT02 es una térmica ESC/POS de 58 mm (32 columnas). Se instala en Windows como cola
  "Nictom IT02" con el driver genérico "Generic / Text Only" sobre el puerto `USB001`; los bytes
  ESC/POS se mandan crudos al spooler con tipo RAW.
- El envío lo hace la propia API en la PC del local (sin servicio aparte ni puerto nuevo), con un
  helper de PowerShell embebido que llama a `winspool.drv` (`WritePrinter`). Los trabajos se
  serializan y el archivo temporal se borra al terminar.
- El comprobante replica el actual: nombre del local, "COMPROBANTE NO FISCAL", mesa, fecha,
  personas, ítems con modificadores, total, medios de pago, propina, leyenda "Documento no fiscal
  - No válido como factura" y "¡Gracias por su visita!". Acentos y ñ en PC850 (`ESC t 2`), corte
    parcial al final.
- Configuración por local en `locations`: `printer_name` (null = sin impresora) y `auto_print`.
  Se editan en **Configuración → Impresora** con detección de impresoras instaladas
  (`GET /api/printers`) y ticket de prueba (`POST /api/printers/test`).
- Las rutas de impresión y detección son síncronas y no se encolan offline. `POST
/api/orders/:id/print` exige `payments:write` (también el mozo) y al menos un pago registrado;
  si la impresora falla responde 502 `PRINT_FAILED` sin afectar el cobro. La web muestra el error
  con opción de reintentar y el PDF sigue disponible.
- No se guarda historial de impresiones (`print_jobs`): el comprobante se rearma desde la cuenta
  y se reimprime desde Caja cuando haga falta.

## D-068 - Impresión automática y botón de comprobante

- Al elegir una impresora en Configuración se activa `auto_print` por defecto (se puede destildar).
  En el local ya quedó configurada "Nictom IT02" con impresión automática al cobrar.
- El botón principal del comprobante (cobro y reimpresión de Caja) manda directo a la térmica
  (`Imprimir comprobante`); el PDF del navegador queda como botón secundario.
- El CSS de impresión usa `@page` de 58 mm con margen 0 y oculta por completo (no solo
  invisibiliza) todo lo que no sea `.receipt-print-area`; así el papel no arrastra URL, fecha,
  título de la página ni menús cuando se imprime desde el navegador.

## D-069 - Tipografía más grande para leer mejor

- La base tipográfica pasa de 16px a 18px (`html { font-size: 112.5% }`). Todo el CSS usa `rem`
  para textos, así que escala de forma pareja.
- Los textos chicos de pantalla (etiquetas, chips, leyendas, contadores, estados, caja y menú)
  suben a un piso de 13–16px; los controles de formulario usan `1rem` (18px) en vez de heredar
  la letra chica de su etiqueta.
- El vuelto del cobro se destaca: más grande (`1.05rem`), en negrita, verde y con fondo suave;
  las etiquetas del cobro y de Caja también suben.
- La impresión térmica ESC/POS y el PDF de 58 mm no cambian: siguen en `pt`/`mm` fijos.
- En mobile los botones de acciones del pedido pasan a dos columnas y las tarjetas permiten
  envolver sus etiquetas para que no se corten con la letra nueva.
- Etiquetas configurables y alta de mesas quedan para más adelante (el alta de mesas se resolvió
  en D-070).

## D-070 - CRUD de mesas y áreas del salón

- La administración del salón vive en **Administración → Salón** (dueño y encargado, permiso
  `catalog:write`); el mozo, la caja y la cocina no ven esas acciones.
- Se pueden crear, renombrar y ordenar áreas (`POST/PATCH/DELETE /api/areas`) y crear, editar,
  mover de área y eliminar mesas (`POST/PATCH/DELETE /api/tables`). El listado sigue siendo
  `GET /api/tables`.
- Las mesas se eliminan con **baja lógica** (`tables.archived_at`, migración `0009`): no se puede
  borrar una mesa con pedido abierto (`409 TABLE_OCCUPIED`) y los pedidos históricos conservan la
  referencia a la mesa. El nombre único por local pasa a ser un índice parcial sobre mesas activas,
  así se puede reutilizar el nombre de una mesa eliminada.
- Un área con mesas (activas o históricas) no se borra (`409 AREA_NOT_EMPTY`); las áreas vacías sí.
  Las mesas archivadas dejan de aparecer en el salón y no se pueden abrir ni usar como destino de
  una mudanza (`404 TABLE_NOT_FOUND`).
- Validaciones: nombre obligatorio (máx. 40), único por local sin distinguir mayúsculas; cubiertos
  enteros de 1 a 50; el área debe existir en el local (`400 INVALID_AREA`).
- Los errores de nombre repetido son `409 AREA_NAME_TAKEN` y `409 TABLE_NAME_TAKEN`. Los cambios
  avisan por WebSocket `tables.updated` para refrescar el salón en los demás dispositivos.

## D-071 - Acceso directo: chequeo de salud por 127.0.0.1

- El acceso directo **RestMai** apunta a `scripts\start-restmai.cmd`; el script levanta la API
  minimizada y abre `http://localhost:3001`.
- En esta PC `Invoke-WebRequest http://localhost:3001/health` con `TimeoutSec 2` daba timeout
  (más de 2 segundos resolviendo `localhost`), mientras que `http://127.0.0.1:3001/health`
  responde en milisegundos. El script agotaba los reintentos y quedaba en `pause` dentro de una
  ventana minimizada, sin abrir el navegador.
- Los chequeos de salud del lanzador usan `http://127.0.0.1:3001/health`. El navegador sigue
  abriendo `http://localhost:3001` para no cambiar el origen de la PWA instalada.
- El acceso directo ahora se crea con ventana normal (`WindowStyle = 1`) para que, si algo falla,
  el mensaje y el `pause` se vean; la API sigue arrancando en su ventana minimizada "RestMai API".

## D-072 - Borrar ventas definitivamente

- En **Caja → Ventas del turno**, dueño y encargado (`sales:delete`) pueden borrar una venta
  cobrada desde el detalle de la venta, con confirmación. Mozo y caja no ven esa acción.
- El borrado es definitivo: se eliminan el pedido, sus ítems, modificadores, comandas y pagos.
  La venta desaparece de Caja, del historial y del Dashboard, y no se puede recuperar.
- Solo se borran ventas cobradas (`orders.status = closed`). Si la mesa está abierta hay que
  deshacer el pago o cancelar el pedido (`409 ORDER_NOT_PAID`).
- La operación devuelve el stock consumido (movimientos `sale` del pedido) y recalcula los turnos
  de caja cerrados que tenían pagos de esa venta: `expectedCents` con los pagos restantes y
  `differenceCents = countedCents - expectedCents`. Los turnos abiertos se calculan solos.
- `DELETE /api/orders/:id` responde `204` y emite `order.updated`, `tables.updated`,
  `kitchen.updated` y `cash.updated`.

## D-073 - Caja sin fondo inicial y "Ver ventas" de cualquier turno

- La caja se abre automáticamente con el primer cobro del turno, sin fondo inicial: el pago crea
  la sesión `open` con `openingCents = 0`, `openedBy` y `openedAt` del pago, en la misma transacción.
  Si ya hay una sesión abierta en el local, se reutiliza. Un pago rechazado no abre la caja.
- Se elimina `POST /api/cash/open`, `openCashSessionSchema`, `OpenCashSessionInput` y `api.cash.open`.
  En la web desaparecen el panel "Abrir caja" y el bloque de fondo inicial en el cobro; el botón
  **Cobrar** funciona directo aunque no haya turno abierto. Cerrar la caja sigue igual desde Caja,
  con efectivo contado y notas.
- El arqueo de los turnos nuevos queda `esperado = ventas en efectivo + propinas en efectivo`. Los
  turnos cerrados anteriores conservan su `opening_cents` guardado y su recálculo histórico; no hay
  migración de datos. El historial **Últimos turnos** oculta la columna **Fondo**, y la tarjeta
  **Apertura** muestra la hora y quién abrió, sin monto.
- Esto reemplaza la parte de D-029 sobre el fondo inicial y de D-053 sobre abrir una caja ante
  `CASH_SESSION_CLOSED`.
- **Ver ventas** ahora es un panel independiente del turno abierto: se muestra para el turno
  seleccionado (`salesSessionId`), sea el actual o uno cerrado del historial. Al iniciar se elige el
  turno abierto o, si no hay, el último cerrado.
- El panel muestra estado, fecha/hora de apertura, quién abrió y total de ventas del turno; si hay
  una caja abierta y se está mirando otro turno ofrece **Volver al turno actual**. El botón
  **Ver ventas** de la fila marca el turno seleccionado y desplaza hasta el panel. Después de cerrar
  la caja sigue mostrando las ventas del turno recién cerrado.
- Se mantienen expandir ventas, **Reimprimir comprobante** y **Borrar venta** (dueño/encargado) con
  el recálculo del arqueo; si el turno no tuvo ventas se muestra "Este turno no tiene ventas.".
