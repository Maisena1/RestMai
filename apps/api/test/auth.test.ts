import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_USERS, userId } from '../src/db/seed-data';
import { bearer, createTestContext, loginAs, WAITER, type TestContext } from './helpers';

let context: TestContext;

beforeAll(() => {
  context = createTestContext();
});

afterAll(async () => {
  await context.close();
});

describe('autenticación', () => {
  it('lista el personal activo sin exponer PINs ni hashes', async () => {
    const response = await context.app.inject({ method: 'GET', url: '/api/auth/staff' });
    expect(response.statusCode).toBe(200);

    const staff = response.json() as Array<{ id: string; name: string; role: string }>;
    expect(staff).toHaveLength(5);
    expect(staff[0]).toHaveProperty('role');
    expect(response.body).not.toContain('pin');
    expect(response.body).not.toContain(DEMO_USERS[0]!.pin);
  });

  it('permite el login con usuario y PIN', async () => {
    const owner = DEMO_USERS[0]!;
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { userId: userId(0), pin: owner.pin },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { token: string; user: { name: string; role: string } };
    expect(body.token).toBeTruthy();
    expect(body.user).toMatchObject({ name: owner.name, role: 'owner' });
  });

  it('rechaza un PIN incorrecto con un mensaje genérico', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { userId: userId(0), pin: '0000' },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      error: { code: 'INVALID_CREDENTIALS', message: 'Usuario o PIN incorrectos' },
    });
  });

  it('valida el formato del PIN', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { userId: userId(0), pin: '12' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('devuelve el usuario autenticado en /me', async () => {
    const token = await loginAs(context.app, 0);
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: bearer(token),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ name: DEMO_USERS[0]!.name, role: 'owner' });
  });

  it('protege las rutas privadas', async () => {
    const me = await context.app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(me.statusCode).toBe(401);
    expect(me.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });

    const menu = await context.app.inject({ method: 'GET', url: '/api/menu' });
    expect(menu.statusCode).toBe(401);
  });

  it('un mozo ve el menú con modificadores', async () => {
    const token = await loginAs(context.app, WAITER);
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/menu',
      headers: bearer(token),
    });

    expect(response.statusCode).toBe(200);
    const menu = response.json() as Array<{
      name: string;
      products: Array<{ name: string; priceCents: number; modifierGroups: unknown[] }>;
    }>;

    expect(menu.length).toBeGreaterThan(0);
    const allProducts = menu.flatMap((category) => category.products);
    expect(allProducts).toHaveLength(20);

    const milanesa = allProducts.find((product) => product.name === 'Milanesa napolitana');
    expect(milanesa).toBeDefined();
    expect(milanesa?.priceCents).toBe(1650000);
    expect(milanesa?.modifierGroups).toHaveLength(3);
  });

  it('un mozo no puede administrar el catálogo', async () => {
    const token = await loginAs(context.app, WAITER);

    const products = await context.app.inject({
      method: 'GET',
      url: '/api/products',
      headers: bearer(token),
    });
    expect(products.statusCode).toBe(403);

    const create = await context.app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: bearer(token),
      payload: { name: 'No permitida' },
    });
    expect(create.statusCode).toBe(403);
  });

  it('rechaza tokens inválidos', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer token-falso' },
    });
    expect(response.statusCode).toBe(401);
  });
});
