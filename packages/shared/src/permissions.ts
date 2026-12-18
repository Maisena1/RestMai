import type { UserRole } from './contracts';

/**
 * Matriz de permisos por rol. La API y la web comparten estas reglas para que
 * el menú de navegación y la autorización del servidor no se contradigan.
 */
export type Permission =
  | 'catalog:read'
  | 'catalog:write'
  | 'menu:read'
  | 'orders:read'
  | 'orders:write'
  | 'kitchen:read'
  | 'kitchen:write'
  | 'payments:read'
  | 'payments:write'
  | 'sales:delete'
  | 'cash:read'
  | 'cash:write'
  | 'stock:read'
  | 'stock:write'
  | 'dashboard:read'
  | 'users:read'
  | 'users:write'
  | 'staff:read'
  | 'staff:write';

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  owner: [
    'catalog:read',
    'catalog:write',
    'menu:read',
    'orders:read',
    'orders:write',
    'kitchen:read',
    'kitchen:write',
    'payments:read',
    'payments:write',
    'sales:delete',
    'cash:read',
    'cash:write',
    'stock:read',
    'stock:write',
    'dashboard:read',
    'staff:read',
    'staff:write',
  ],
  manager: [
    'catalog:read',
    'catalog:write',
    'menu:read',
    'orders:read',
    'orders:write',
    'kitchen:read',
    'kitchen:write',
    'payments:read',
    'payments:write',
    'sales:delete',
    'cash:read',
    'cash:write',
    'stock:read',
    'stock:write',
    'dashboard:read',
    'staff:read',
    'staff:write',
  ],
  waiter: [
    'menu:read',
    'orders:read',
    'orders:write',
    'payments:read',
    'payments:write',
    'cash:read',
    'cash:write',
  ],
  kitchen: ['menu:read', 'orders:read', 'kitchen:read', 'kitchen:write', 'stock:read'],
  cashier: [
    'menu:read',
    'orders:read',
    'payments:read',
    'payments:write',
    'cash:read',
    'cash:write',
    'stock:read',
  ],
  // Rol técnico de soporte: solo administra usuarios y resetea PINs.
  programmer: ['users:read', 'users:write'],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canManageCatalog(role: UserRole): boolean {
  return hasPermission(role, 'catalog:write');
}

export function canTakeOrders(role: UserRole): boolean {
  return hasPermission(role, 'orders:write');
}

export function canUseKitchen(role: UserRole): boolean {
  return hasPermission(role, 'kitchen:write');
}

export function canViewKitchen(role: UserRole): boolean {
  return hasPermission(role, 'kitchen:read');
}

/** Cobrar y registrar pagos. */
export function canCollectPayments(role: UserRole): boolean {
  return hasPermission(role, 'payments:write');
}

/** Borrar ventas definitivamente (solo dueño y encargado). */
export function canDeleteSales(role: UserRole): boolean {
  return hasPermission(role, 'sales:delete');
}

/** Abrir y cerrar la caja. */
export function canManageCash(role: UserRole): boolean {
  return hasPermission(role, 'cash:write');
}

export function canViewCash(role: UserRole): boolean {
  return hasPermission(role, 'cash:read');
}

/** Editar insumos, recetas y movimientos de stock. */
export function canManageStock(role: UserRole): boolean {
  return hasPermission(role, 'stock:write');
}

export function canViewStock(role: UserRole): boolean {
  return hasPermission(role, 'stock:read');
}

/** Panel de números del dueño. */
export function canViewDashboard(role: UserRole): boolean {
  return hasPermission(role, 'dashboard:read');
}

/** Sección de usuarios (rol programador). */
export function canManageUsers(role: UserRole): boolean {
  return hasPermission(role, 'users:write');
}

export function canViewUsers(role: UserRole): boolean {
  return hasPermission(role, 'users:read');
}

/** Personal del local (mozos, cocina, caja): lo maneja el dueño/encargado. */
export function canManageStaff(role: UserRole): boolean {
  return hasPermission(role, 'staff:write');
}

export function canViewStaff(role: UserRole): boolean {
  return hasPermission(role, 'staff:read');
}

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Dueño/a',
  manager: 'Encargado/a',
  waiter: 'Mozo/a',
  kitchen: 'Cocina',
  cashier: 'Caja',
  programmer: 'Programador/a',
};
