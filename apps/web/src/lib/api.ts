import type {
  AddOrderItemInput,
  AreaInput,
  AreaUpdate,
  AreaWithTables,
  AuthUser,
  BillSummary,
  CashSessionSale,
  CashSessionSummary,
  Category,
  CategoryInput,
  CategoryUpdate,
  CreateStaffInput,
  DashboardSummary,
  FrequentProduct,
  Ingredient,
  IngredientInput,
  IngredientUpdate,
  KitchenBoard,
  KitchenTicket,
  LocationSettings,
  LoginResult,
  MenuCategory,
  ModifierGroup,
  ModifierGroupInput,
  ModifierGroupUpdate,
  NetworkInfo,
  Order,
  PrintResult,
  PrinterInfo,
  Product,
  ProductInput,
  ProductUpdate,
  Recipe,
  RecipeInput,
  RegisterPaymentInput,
  StaffMember,
  Station,
  StockMovement,
  StockMovementInput,
  TableInput,
  TableUpdate,
  TableWithOrder,
  UpdateOrderItemInput,
  UpdateSettingsInput,
  UpdateStaffInput,
  UserSummary,
} from '@restmai/shared';

import { createId } from '@restmai/shared';
import { enqueueOperation, readSnapshot, saveSnapshot } from './offline';

const TOKEN_KEY = 'restmai.token';
const API_BASE = import.meta.env.VITE_API_URL?.replace(/\/$/, '') ?? '';

let authToken: string | null = readStoredToken();

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  authToken = token;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Sin storage (modo privado): la sesión dura lo que la pestaña.
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  /** Texto corto para mostrar en la cola offline. */
  label?: string;
  /**
   * Si la red falla, guardar la escritura en la cola offline.
   * Las llamadas de autenticación lo apagan: el PIN nunca se guarda en IndexedDB.
   */
  queueOffline?: boolean;
}

const REQUEST_TIMEOUT_MS = 12_000;

/** Fetch con timeout propio (AbortSignal.timeout no está en navegadores viejos). */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new ApiError(0, 'TIMEOUT', 'La API tardó demasiado en responder');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Chequeo liviano de que el servidor responde (para la pantalla de login). */
export async function checkApiHealth(): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(`${API_BASE}/health`, {}, 4000);
    return response.ok;
  } catch {
    return false;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, label, queueOffline = true } = options;
  const isMutation = method !== 'GET';
  // La clave de idempotencia viaja en escrituras: si se corta la red después
  // de que el servidor procesó, el reintento recibe la misma respuesta.
  const operationId = isMutation && queueOffline ? createId() : null;

  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (auth && authToken) headers.authorization = `Bearer ${authToken}`;
  if (operationId) headers['idempotency-key'] = operationId;

  let response: Response;
  try {
    response = await fetchWithTimeout(`${API_BASE}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (isMutation && operationId && queueOffline) {
      try {
        await enqueueOperation({
          operationId,
          method,
          path,
          body,
          label: label ?? `${method} ${path}`,
        });
      } catch {
        // Sin IndexedDB no hay cola: se informa el error de red normal.
      }
      throw new ApiError(
        0,
        'OFFLINE_QUEUED',
        'Sin conexión: la operación quedó en cola y se enviará al reconectar',
      );
    }

    if (error instanceof ApiError) throw error;

    try {
      const cached = await readSnapshot<T>(path);
      if (cached !== null) return cached;
    } catch {
      // Sin cache disponible se sigue con el error de red.
    }

    throw new ApiError(0, 'NETWORK_ERROR', 'No se pudo conectar con el servidor');
  }

  if (response.status === 401 && auth) {
    setAuthToken(null);
    window.dispatchEvent(new Event('restmai:unauthorized'));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const payload: unknown = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const errorBody = payload as {
      error?: { code?: string; message?: string; details?: unknown };
    };
    throw new ApiError(
      response.status,
      errorBody.error?.code ?? 'API_ERROR',
      errorBody.error?.message ?? 'Ocurrió un error inesperado',
      errorBody.error?.details,
    );
  }

  if (!isMutation) {
    try {
      await saveSnapshot(path, payload);
    } catch {
      // Sin IndexedDB igual funciona online.
    }
  }

  return payload as T;
}

export const api = {
  auth: {
    staff: () => request<StaffMember[]>('/auth/staff', { auth: false }),
    login: (userId: string, pin: string) =>
      request<LoginResult>('/auth/login', {
        method: 'POST',
        auth: false,
        body: { userId, pin },
        queueOffline: false,
        label: 'Ingresar',
      }),
    me: () => request<AuthUser>('/auth/me'),
  },
  menu: {
    list: () => request<MenuCategory[]>('/menu'),
  },
  areas: {
    create: (input: AreaInput) =>
      request<AreaWithTables>('/areas', { method: 'POST', body: input }),
    update: (id: string, input: AreaUpdate) =>
      request<AreaWithTables>(`/areas/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => request<void>(`/areas/${id}`, { method: 'DELETE' }),
  },
  tables: {
    list: () => request<AreaWithTables[]>('/tables'),
    create: (input: TableInput) =>
      request<TableWithOrder>('/tables', { method: 'POST', body: input }),
    update: (id: string, input: TableUpdate) =>
      request<TableWithOrder>(`/tables/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => request<void>(`/tables/${id}`, { method: 'DELETE' }),
  },
  orders: {
    get: (id: string) => request<Order>(`/orders/${id}`),
    open: (tableId: string, guestCount: number) =>
      request<Order>('/orders', { method: 'POST', body: { tableId, guestCount } }),
    addItem: (orderId: string, input: AddOrderItemInput) =>
      request<Order>(`/orders/${orderId}/items`, { method: 'POST', body: input }),
    updateItem: (orderId: string, itemId: string, input: UpdateOrderItemInput) =>
      request<Order>(`/orders/${orderId}/items/${itemId}`, {
        method: 'PATCH',
        body: input,
      }),
    removeItem: (orderId: string, itemId: string) =>
      request<Order>(`/orders/${orderId}/items/${itemId}`, { method: 'DELETE' }),
    send: (orderId: string) => request<Order>(`/orders/${orderId}/send`, { method: 'POST' }),
    confirm: (orderId: string) =>
      request<Order>(`/orders/${orderId}/confirm`, {
        method: 'POST',
        label: 'Confirmar pedido',
      }),
    move: (orderId: string, tableId: string) =>
      request<Order>(`/orders/${orderId}/move`, { method: 'POST', body: { tableId } }),
    merge: (orderId: string, sourceOrderId: string) =>
      request<Order>(`/orders/${orderId}/merge`, {
        method: 'POST',
        body: { sourceOrderId },
      }),
    cancel: (orderId: string) => request<void>(`/orders/${orderId}/cancel`, { method: 'POST' }),
    requestBill: (orderId: string) =>
      request<Order>(`/orders/${orderId}/request-bill`, { method: 'POST' }),
    bill: (orderId: string) => request<BillSummary>(`/orders/${orderId}/bill`),
    addPayment: (orderId: string, input: RegisterPaymentInput) =>
      request<{ bill: BillSummary; closed: boolean }>(`/orders/${orderId}/payments`, {
        method: 'POST',
        body: input,
      }),
    removePayment: (orderId: string, paymentId: string) =>
      request<BillSummary>(`/orders/${orderId}/payments/${paymentId}`, { method: 'DELETE' }),
    removeSale: (orderId: string) => request<void>(`/orders/${orderId}`, { method: 'DELETE' }),
    print: (orderId: string) =>
      request<PrintResult>(`/orders/${orderId}/print`, {
        method: 'POST',
        queueOffline: false,
        label: 'Imprimir comprobante',
      }),
    frequentProducts: (limit = 8) =>
      request<FrequentProduct[]>(`/orders/frequent-products?limit=${limit}`),
  },
  cash: {
    current: () => request<CashSessionSummary | null>('/cash/current'),
    sessions: (limit = 10) => request<CashSessionSummary[]>(`/cash/sessions?limit=${limit}`),
    sessionSales: (sessionId: string) =>
      request<CashSessionSale[]>(`/cash/sessions/${sessionId}/sales`),
    open: (openingCents: number) =>
      request<CashSessionSummary>('/cash/open', { method: 'POST', body: { openingCents } }),
    close: (countedCents: number, notes?: string | null) =>
      request<CashSessionSummary>('/cash/close', {
        method: 'POST',
        body: { countedCents, notes: notes ?? null },
      }),
  },
  ingredients: {
    list: () => request<Ingredient[]>('/ingredients'),
    create: (input: IngredientInput) =>
      request<Ingredient>('/ingredients', { method: 'POST', body: input }),
    update: (id: string, input: IngredientUpdate) =>
      request<Ingredient>(`/ingredients/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => request<void>(`/ingredients/${id}`, { method: 'DELETE' }),
    movements: (id: string, limit = 30) =>
      request<StockMovement[]>(`/ingredients/${id}/movements?limit=${limit}`),
    addMovement: (id: string, input: StockMovementInput) =>
      request<{ ingredient: Ingredient; movement: StockMovement }>(`/ingredients/${id}/movements`, {
        method: 'POST',
        body: input,
      }),
  },
  recipes: {
    get: (productId: string) => request<Recipe>(`/products/${productId}/recipe`),
    save: (productId: string, input: RecipeInput) =>
      request<Recipe>(`/products/${productId}/recipe`, { method: 'PUT', body: input }),
  },
  dashboard: {
    get: (from: string, to: string, tzOffsetMinutes: number) =>
      request<DashboardSummary>(
        `/dashboard?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&tzOffsetMinutes=${tzOffsetMinutes}`,
      ),
  },
  kitchen: {
    board: (station: Station) => request<KitchenBoard>(`/kitchen/board?station=${station}`),
    start: (ticketId: string) =>
      request<KitchenTicket>(`/tickets/${ticketId}/start`, { method: 'POST' }),
    ready: (ticketId: string) =>
      request<KitchenTicket>(`/tickets/${ticketId}/ready`, { method: 'POST' }),
  },
  settings: {
    get: () => request<LocationSettings>('/settings'),
    update: (input: UpdateSettingsInput) =>
      request<LocationSettings>('/settings', {
        method: 'PATCH',
        body: input,
      }),
  },
  users: {
    list: () => request<UserSummary[]>('/users'),
    resetPin: (id: string, pin: string) =>
      request<UserSummary>(`/users/${id}/pin`, { method: 'PATCH', body: { pin } }),
  },
  staff: {
    list: () => request<UserSummary[]>('/staff'),
    create: (input: CreateStaffInput) =>
      request<UserSummary>('/staff', { method: 'POST', body: input }),
    update: (id: string, input: UpdateStaffInput) =>
      request<UserSummary>(`/staff/${id}`, { method: 'PATCH', body: input }),
    resetPin: (id: string, pin: string) =>
      request<UserSummary>(`/staff/${id}/pin`, { method: 'PATCH', body: { pin } }),
  },
  printers: {
    list: () => request<PrinterInfo[]>('/printers'),
    test: () =>
      request<PrintResult>('/printers/test', {
        method: 'POST',
        queueOffline: false,
        label: 'Impresión de prueba',
      }),
  },
  system: {
    network: () => request<NetworkInfo>('/system/network'),
  },
  categories: {
    list: () => request<Category[]>('/categories'),
    create: (input: CategoryInput) =>
      request<Category>('/categories', { method: 'POST', body: input }),
    update: (id: string, input: CategoryUpdate) =>
      request<Category>(`/categories/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => request<void>(`/categories/${id}`, { method: 'DELETE' }),
  },
  products: {
    list: () => request<Product[]>('/products?includeInactive=true'),
    create: (input: ProductInput) => request<Product>('/products', { method: 'POST', body: input }),
    update: (id: string, input: ProductUpdate) =>
      request<Product>(`/products/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => request<void>(`/products/${id}`, { method: 'DELETE' }),
  },
  modifierGroups: {
    list: () => request<ModifierGroup[]>('/modifier-groups'),
    create: (input: ModifierGroupInput) =>
      request<ModifierGroup>('/modifier-groups', { method: 'POST', body: input }),
    update: (id: string, input: ModifierGroupUpdate) =>
      request<ModifierGroup>(`/modifier-groups/${id}`, { method: 'PATCH', body: input }),
    remove: (id: string) => request<void>(`/modifier-groups/${id}`, { method: 'DELETE' }),
  },
};
