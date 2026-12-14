import type { UserRole } from './contracts';

/**
 * Matriz de permisos por rol. La API y la web comparten estas reglas para que
 * el menú de navegación y la autorización del servidor no se contradigan.
 */
export type Permission = 'catalog:read' | 'catalog:write' | 'menu:read';

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  owner: ['catalog:read', 'catalog:write', 'menu:read'],
  manager: ['catalog:read', 'catalog:write', 'menu:read'],
  waiter: ['menu:read'],
  kitchen: ['menu:read'],
  cashier: ['menu:read'],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canManageCatalog(role: UserRole): boolean {
  return hasPermission(role, 'catalog:write');
}

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Dueño/a',
  manager: 'Encargado/a',
  waiter: 'Mozo/a',
  kitchen: 'Cocina',
  cashier: 'Caja',
};
