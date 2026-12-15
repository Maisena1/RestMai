import { describe, expect, it } from 'vitest';
import { verifyPin } from '../src/auth/pin';
import { createDatabase, migrateDatabase } from '../src/db/client';
import { initializeFirstLocation } from '../src/db/init';
import { locations, tables, tenants, users } from '../src/db/schema';
import { eq } from 'drizzle-orm';

function emptyDatabase() {
  const connection = createDatabase(':memory:');
  migrateDatabase(connection.db);
  return connection;
}

describe('instalación inicial de un local', () => {
  it('crea el local, el dueño, el mozo y las mesas sin datos demo', () => {
    const connection = emptyDatabase();
    const result = initializeFirstLocation(connection.db, {
      restaurantName: 'Café Central',
      ownerName: 'Juan Pérez',
      ownerPin: '1234',
      waiterName: 'Pedro Gómez',
      waiterPin: '4321',
      tableCount: 6,
    });

    expect(result.tenantSlug).toBe('cafe-central');
    expect(result.tableCount).toBe(6);
    expect(connection.db.select().from(tenants).all()).toHaveLength(1);
    expect(connection.db.select().from(locations).all()).toHaveLength(1);
    expect(connection.db.select().from(tables).all()).toHaveLength(6);

    const owner = connection.db.select().from(users).where(eq(users.id, result.ownerId)).get()!;
    expect(owner).toMatchObject({ name: 'Juan Pérez', role: 'owner' });
    expect(verifyPin('1234', owner.pinHash, owner.pinSalt)).toBe(true);
    expect(verifyPin('9999', owner.pinHash, owner.pinSalt)).toBe(false);

    const waiter = connection.db.select().from(users).where(eq(users.id, result.waiterId!)).get()!;
    expect(waiter).toMatchObject({ name: 'Pedro Gómez', role: 'waiter' });
    expect(verifyPin('4321', waiter.pinHash, waiter.pinSalt)).toBe(true);

    const location = connection.db.select().from(locations).get()!;
    expect(location.name).toBe('Café Central');

    connection.sqlite.close();
  });

  it('no permite inicializar dos veces ni PINs inválidos', () => {
    const connection = emptyDatabase();
    initializeFirstLocation(connection.db, {
      restaurantName: 'Café Central',
      ownerName: 'Juan Pérez',
      ownerPin: '1234',
    });

    expect(() =>
      initializeFirstLocation(connection.db, {
        restaurantName: 'Otro',
        ownerName: 'Otro',
        ownerPin: '1234',
      }),
    ).toThrow(/Ya hay datos instalados/);

    connection.sqlite.close();

    const fresh = emptyDatabase();
    expect(() =>
      initializeFirstLocation(fresh.db, {
        restaurantName: 'Café',
        ownerName: 'Juan',
        ownerPin: '12',
      }),
    ).toThrow(/4 dígitos/);
    fresh.sqlite.close();
  });
});
