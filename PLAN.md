# Plan de acción: Sistema de gestión para restaurantes (tipo Fudo)

## Instrucciones para el agente

Vas a construir, fase por fase, un sistema POS y de gestión para restaurantes, bares y cafeterías. Reglas de trabajo:

1. Trabajá una fase a la vez. No empieces la siguiente hasta cumplir el criterio "Listo cuando" de la actual.
2. Al terminar cada fase: corré los tests, hacé un commit con mensaje claro y resumí qué quedó hecho y qué falta.
3. Si una decisión no está definida acá, elegí la opción más simple, anotala en `docs/decisiones.md` y seguí.
4. Escribí tests para la lógica de negocio (totales, stock, sincronización). No hace falta testear la UI al detalle.
5. Código y nombres técnicos en inglés. Textos de interfaz en español rioplatense (Argentina).
6. Todo el dinero se guarda como enteros en centavos. Nunca floats.

## Objetivo del producto

Un sistema para que un restaurante tome pedidos por mesa, mande comandas a cocina y barra, cobre, controle stock y vea el estado del negocio desde el celular.

Diferenciales sobre sistemas existentes:

- Funciona sin internet y sincroniza solo al volver la conexión.
- Pantalla de cocina (KDS) con tiempos y alertas de demora.
- Comandero del mozo rápido, pensado para una mano.
- Alertas de stock bajo con sugerencia de reposición, y de mermas (stock teórico vs. real).
- Dashboard simple para el dueño.

## Stack

- Monorepo con npm workspaces (usar siempre `npm`, nunca pnpm ni yarn): `apps/api`, `apps/web`, `apps/print-agent`, `packages/shared`.
- Backend: Node.js + TypeScript + Fastify.
- Base de datos: SQLite (archivo local) con `better-sqlite3` y Drizzle ORM (migraciones versionadas). Activar modo WAL y `foreign_keys = ON` al abrir la conexión. IDs UUID como texto, fechas en formato ISO 8601 UTC como texto, dinero en enteros (centavos). Sin tipos específicos de Postgres (jsonb, arrays): guardar JSON como texto.
- Frontend: React + Vite + TypeScript, como PWA (instalable).
- Offline: IndexedDB con Dexie y una cola de operaciones pendientes (outbox).
- Tiempo real (cocina, mesas): WebSocket.
- Validación compartida: Zod en `packages/shared`.
- Tests: Vitest.
- Entorno local: no requiere Docker ni servidor de base de datos; la base es un archivo (por ejemplo `data/maiRest.db`, ignorado por git).

Preparación multi-cliente: todas las tablas de negocio llevan `tenant_id` desde el día uno, aunque al principio haya un solo local.

## Notas sobre SQLite

- SQLite admite un solo escritor a la vez. Es suficiente para un local, pero hay que mantener las transacciones cortas y usar `busy_timeout`.
- Un solo proceso de la API accede a la base. No abrir el archivo desde otros procesos para escribir.
- Si en el futuro se pasa a varios clientes o locales con mucha carga, el acceso a datos debe quedar aislado en una capa de repositorios para poder migrar a PostgreSQL sin reescribir la lógica de negocio.

## Modelo de datos (resumen)

- `tenants`, `locations`
- `users` (roles: owner, manager, waiter, kitchen, cashier)
- `categories`, `products`, `modifier_groups`, `modifiers`
- `areas`, `tables` (con estado: free, occupied, delayed, bill_requested)
- `orders`, `order_items` (con `modifiers`, `note`, `station`: kitchen o bar, `status`)
- `payments` (método, monto, propina), `cash_sessions` (apertura y cierre de caja)
- `ingredients`, `recipes`, `stock_movements`, `stock_counts`
- `sync_operations` (para idempotencia)

Todos los IDs son UUID generados en el cliente para poder crear datos offline.

---

## Fase 0: Base del proyecto

Tareas:
- Crear el monorepo, configuración de TypeScript, ESLint y Prettier.
- Crear el script `npm run dev:all` en el `package.json` raíz: levanta con un solo comando todo el sistema a la vez: API, frontend y servicio de impresión (`print-agent`) (usar `concurrently`, con prefijos y colores en la salida para distinguir cada proceso). Si un proceso falla, mostrar el error claro sin dejar al otro huérfano. Dejar también `npm run dev:api` y `npm run dev:web` para levantarlos por separado, y `npm run dev:agent` para el servicio de impresión. Hasta que exista el `print-agent` (Fase 4), `dev:all` solo levanta los procesos que ya existan, sin fallar. Cuando se cree, debe sumarse a `dev:all` automáticamente. Si no hay impresora conectada, el agente arranca igual con el simulador.
- Configurar la base SQLite con scripts de migración (`npm run db:migrate`) y seed con datos de ejemplo (un menú de 20 productos, 10 mesas).
- CI básico: lint + tests.

Listo cuando: `npm run dev:all` levanta todos los servicios juntos (API, web y, cuando exista, el servicio de impresión), y un endpoint `/health` responde.

## Fase 1: Autenticación y catálogo

Tareas:
- Login con usuario y PIN (rápido para mozos) y roles con permisos.
- ABM de categorías, productos y modificadores (ej. "sin cebolla", punto de cocción).
- Cada producto define su estación (cocina o barra).
- Pantalla de administración simple.

Listo cuando: un manager crea un producto con modificadores y un mozo lo ve en su menú.

## Fase 2: Salón, mesas y pedidos

Tareas:
- Mapa o lista de mesas con estados por color y texto.
- Abrir mesa, tomar pedido, agregar ítems con modificadores y notas, quitar ítems, mover o unir mesas.
- Comandero móvil: interfaz de pocos toques, productos frecuentes arriba.
- Al enviar el pedido se divide en comandas por estación.

Listo cuando: un mozo abre la mesa 7, carga 4 ítems y la comanda queda registrada con su estación.

## Fase 3: Pantalla de cocina (KDS)

Tareas:
- Vista por estación con tickets en tiempo real (WebSocket).
- Estados por ítem: nuevo, en preparación, listo. Al marcar "listo" se avisa al mozo.
- Temporizador por ticket con alerta visual al superar el tiempo objetivo (configurable).
- Mesa pasa a estado "demora" automáticamente si se supera el umbral.

Listo cuando: un pedido enviado desde el comandero aparece en la cocina en menos de 1 segundo y el mozo recibe el aviso al marcarlo listo.

## Fase 4: Caja y cobros

Tareas:
- Cobro por mesa: efectivo, tarjeta, transferencia/QR (registro manual en esta fase), pagos mixtos.
- División de cuenta por ítem o por partes iguales; propina.
- Apertura y cierre de caja con arqueo y diferencias.
- Comprobante impreso en la impresora fiscal, **solo como documento no fiscal** (ver sección siguiente). PDF como alternativa.

Listo cuando: se cobra una mesa con dos métodos de pago, la caja cierra, el total coincide con los pagos registrados y se imprime el comprobante no fiscal de esa mesa.

### Impresión en la fiscalizadora (solo documentos no fiscales)

Alcance estricto:

- La impresora fiscal se usa únicamente en modo documento no fiscal (texto libre). No se emiten facturas ni tickets fiscales, y no se ejecutan cierres X/Z ni se toca la memoria fiscal.
- Todo comprobante lleva en el encabezado y en el pie la leyenda "COMPROBANTE NO FISCAL - NO VÁLIDO COMO FACTURA".
- No usar numeración que se parezca a la de un comprobante fiscal.

Diseño:

- Definir la interfaz `ReceiptPrinter` con el método `printNonFiscal(receipt)`. Implementaciones: `FiscalPrinterNonFiscal` (primera), `PdfReceipt` (alternativa) y `PrinterSimulator` (escribe en consola o archivo, para desarrollar sin hardware). Una futura `FiscalPrinterFiscal` queda como interfaz vacía, sin implementar.
- Una app web no puede hablar de forma confiable con un puerto serie/USB. Crear un servicio local `apps/print-agent` (Node) que corre en la PC del local conectada a la impresora. Recibe los trabajos de impresión desde la app por HTTP/WebSocket, los guarda en una cola local con reintentos y funciona aunque no haya internet (solo red local).
- Cada trabajo tiene un `print_job_id` único, así un reenvío no imprime dos veces.
- Registrar los trabajos en la tabla `print_jobs` (id, tipo, contenido, estado, intentos, error, usuario). La reimpresión queda auditada.
- El protocolo depende de la marca y el modelo (Hasar, Epson u otra). Implementar un driver por marca detrás de la interfaz `NonFiscalDriver`, empezando por el modelo del local. Antes de escribir el protocolo desde cero, evaluar librerías existentes.

Selección y detección de impresoras:

- El `print-agent` detecta las impresoras disponibles en la PC del local: las instaladas en el sistema operativo (spooler de Windows o CUPS en Linux/macOS), los puertos serie y los dispositivos USB. Las impresoras de red no se pueden detectar de forma confiable, así que se agregan a mano con IP y puerto.
- Una fiscalizadora no siempre se identifica sola por marca o modelo. Al agregarla, el usuario elige la marca (el driver) y el agente prueba la conexión.
- El simulador aparece siempre como una opción más de la lista.
- Pantalla de configuración "Impresoras" (solo roles owner y manager):
  - Lista de impresoras detectadas y agregadas, con estado (disponible, sin conexión).
  - Botón "Actualizar" para volver a detectar.
  - Botón "Imprimir prueba" que manda un comprobante de ejemplo con la leyenda no fiscal.
  - Opción "Usar como predeterminada". Solo una puede ser la predeterminada por local.
  - Poder renombrar cada impresora (por ejemplo "Caja" o "Barra") y desactivarla.
- Al cobrar una mesa, la impresión sale por la impresora predeterminada. Hay un selector para cambiar a otra solo en esa impresión, y la reimpresión también permite elegir.
- Si la predeterminada no está disponible, mostrar un aviso claro y ofrecer elegir otra impresora o generar el PDF. El trabajo de impresión queda en la cola y no se pierde.
- Guardar la configuración en la tabla `printers` (id, location_id, nombre, tipo de conexión, parámetros, driver, es_predeterminada, activa). La API del agente expone al menos: listar impresoras, agregar, probar, marcar predeterminada e imprimir.

Primera tarea de esta sección (bloqueante): confirmar marca, modelo, tipo de conexión (serie, USB o Ethernet) y conseguir el manual de protocolo de programación. Si falta alguno de estos datos, frenar y pedirlo.

Contenido del comprobante: nombre del local, mesa, mozo, fecha y hora, ítems con cantidad y precio, subtotal, propina, total, medios de pago y la leyenda no fiscal. Respetar el ancho de línea del modelo y probar qué caracteres acepta (tildes, ñ, símbolos); si no los acepta, normalizar el texto.

Listo cuando: desde el cobro de una mesa se imprime el comprobante no fiscal en la impresora real, sin duplicados aunque se reintente, y el flujo completo se puede probar con el simulador. Además, desde la pantalla "Impresoras" se ven las impresoras conectadas, se puede mandar una prueba a cada una, elegir una como predeterminada y la elección se mantiene al reiniciar el sistema.

Nota para después: la facturación electrónica de ARCA (ex AFIP) va en una fase posterior, integrando un proveedor o el web service oficial. Dejar la interfaz `InvoiceProvider` definida pero sin implementar. Cuando llegue ese momento, el cambio principal será pasar la impresora del modo no fiscal al fiscal sin tocar el resto del cobro.

## Fase 5: Stock y recetas

Tareas:
- ABM de insumos con unidad de medida y stock mínimo.
- Recetas: cada producto consume insumos; al cerrar la venta se descuentan automáticamente.
- Ingreso de compras, ajustes y conteos físicos.
- Cálculo de stock teórico vs. real y de merma por insumo.
- Alerta de stock bajo con sugerencia de reposición según ventas de los últimos 14 días.

Listo cuando: vender 3 milanesas descuenta los insumos de la receta y aparece alerta al cruzar el mínimo.

## Fase 6: Modo offline y sincronización

Es la fase más delicada. Diseño:

- Service worker para cachear la app y el menú.
- Toda acción de escritura se guarda primero en IndexedDB y en una cola `outbox` con ID de operación único.
- Al volver la conexión, la cola se envía en orden; el servidor es idempotente (si recibe el mismo `operation_id` dos veces, lo ignora).
- Resolución de conflictos: el servidor gana en cobros y cierres de caja; en pedidos se hace merge por ítem.
- Indicador visible de estado: en línea, sin internet (con cantidad de operaciones pendientes), sincronizando.

Tareas de prueba obligatorias:
- Simular corte de internet a mitad de un pedido y recuperarlo.
- Dos mozos editando la misma mesa, uno de ellos offline.
- Reenvío duplicado de la misma operación.

Listo cuando: se toma un pedido completo sin internet, se reconecta y todo aparece sin duplicados en cocina y reportes.

## Fase 7: Dashboard del dueño

Tareas:
- Tarjetas: ventas del día, tickets, ticket promedio, mesas ocupadas, tiempo promedio en cocina.
- Ventas por hora, comparación con el mismo día de la semana anterior, ranking de más vendidos.
- Panel de alertas: stock bajo, mesas con demora, mermas anómalas, diferencias de caja.
- Diseño mobile-first.

Listo cuando: el dueño ve en su celular cifras que coinciden con los pagos y pedidos reales del día.

## Fase 8: Endurecimiento y despliegue

Tareas:
- Logs estructurados, manejo de errores, rate limiting y backups automáticos de la base (copia periódica del archivo SQLite con la API de backup de `better-sqlite3`, no copiando el archivo en caliente).
- Tests end-to-end de los flujos críticos (pedido, cobro, cierre de caja, offline).
- Deploy en un VPS (con o sin Docker) con el archivo de la base en un volumen persistente, HTTPS y variables de entorno documentadas.
- README con instalación, arquitectura y cómo agregar un local nuevo.

Listo cuando: un tercero puede levantar el sistema siguiendo solo el README.

---

## Ideas para más adelante (no implementar ahora)

- Facturación electrónica ARCA.
- Integraciones de pagos (Mercado Pago QR, posnet).
- Pedidos online y delivery.
- Impresión de comandas en impresoras térmicas.
- Multi-local con reportes consolidados.
- Programa de fidelización y reservas.

## Criterios de calidad generales

- Cada pantalla del mozo debe poder usarse con una mano y toques grandes (mínimo 44 px).
- Ninguna acción crítica puede perderse por falta de internet.
- Los totales se calculan en un solo lugar (`packages/shared`) y se reutilizan en cliente y servidor.
