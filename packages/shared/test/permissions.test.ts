import { describe, expect, it } from 'vitest';
import { canDeleteSales } from '../src/permissions';

describe('permisos de ventas', () => {
  it('solo dueño y encargado pueden borrar ventas', () => {
    expect(canDeleteSales('owner')).toBe(true);
    expect(canDeleteSales('manager')).toBe(true);
    expect(canDeleteSales('waiter')).toBe(false);
    expect(canDeleteSales('cashier')).toBe(false);
    expect(canDeleteSales('kitchen')).toBe(false);
    expect(canDeleteSales('programmer')).toBe(false);
  });
});
