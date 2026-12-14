import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { categoryId, modifierGroupId, productId } from '../src/db/seed-data';
import { bearer, createTestContext, loginAs, MANAGER, WAITER, type TestContext } from './helpers';

let context: TestContext;
let managerToken: string;
let waiterToken: string;

interface CategoryDto {
  id: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

interface ModifierDto {
  id: string;
  name: string;
  priceCents: number;
}

interface GroupDto {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  required: boolean;
  modifiers: ModifierDto[];
}

interface ProductDto {
  id: string;
  name: string;
  categoryId: string;
  priceCents: number;
  active: boolean;
  station: string;
  modifierGroups: GroupDto[];
}

beforeAll(async () => {
  context = createTestContext();
  managerToken = await loginAs(context.app, MANAGER);
  waiterToken = await loginAs(context.app, WAITER);
});

afterAll(async () => {
  await context.close();
});

describe('catálogo', () => {
  it('el manager puede crear un grupo de modificadores con opciones', async () => {
    const response = await context.app.inject({
      method: 'POST',
      url: '/api/modifier-groups',
      headers: bearer(managerToken),
      payload: {
        name: 'Término de la carne',
        minSelect: 1,
        maxSelect: 1,
        required: true,
        sortOrder: 15,
        modifiers: [
          { name: 'Jugoso', priceCents: 0, sortOrder: 10 },
          { name: 'A punto', priceCents: 0, sortOrder: 20 },
          { name: 'Cocido', priceCents: 0, sortOrder: 30 },
        ],
      },
    });

    expect(response.statusCode).toBe(201);
    const group = response.json() as GroupDto;
    expect(group.name).toBe('Término de la carne');
    expect(group.required).toBe(true);
    expect(group.modifiers).toHaveLength(3);
  });

  it('crea un producto con modificadores y el mozo lo ve en el menú', async () => {
    const groupsResponse = await context.app.inject({
      method: 'GET',
      url: '/api/modifier-groups',
      headers: bearer(managerToken),
    });
    const groups = groupsResponse.json() as GroupDto[];
    const cooking = groups.find((group) => group.name === 'Punto de cocción');
    expect(cooking).toBeDefined();

    const createResponse = await context.app.inject({
      method: 'POST',
      url: '/api/products',
      headers: bearer(managerToken),
      payload: {
        name: 'Risotto de hongos',
        description: 'Arroz carnaroli, hongos de pino y parmesano.',
        categoryId: categoryId(2),
        priceCents: 1590000,
        station: 'kitchen',
        active: true,
        sortOrder: 5,
        modifierGroupIds: [cooking!.id],
      },
    });

    expect(createResponse.statusCode).toBe(201);
    const product = createResponse.json() as ProductDto;
    expect(product.modifierGroups.map((group) => group.name)).toContain('Punto de cocción');

    const menuResponse = await context.app.inject({
      method: 'GET',
      url: '/api/menu',
      headers: bearer(waiterToken),
    });
    expect(menuResponse.statusCode).toBe(200);

    const menu = menuResponse.json() as Array<{ id: string; products: ProductDto[] }>;
    const found = menu
      .flatMap((category) => category.products)
      .find((item) => item.id === product.id);
    expect(found).toBeDefined();
    expect(found?.name).toBe('Risotto de hongos');
    expect(found?.priceCents).toBe(1590000);
    expect(found?.modifierGroups).toHaveLength(1);
    expect(found?.modifierGroups[0]?.modifiers).toHaveLength(3);
  });

  it('valida categorías y precios al crear productos', async () => {
    const invalidCategory = await context.app.inject({
      method: 'POST',
      url: '/api/products',
      headers: bearer(managerToken),
      payload: {
        name: 'Producto huérfano',
        categoryId: '00000000-0000-4000-8000-000000000000',
        priceCents: 1000,
        station: 'kitchen',
      },
    });
    expect(invalidCategory.statusCode).toBe(400);
    expect(invalidCategory.json()).toMatchObject({ error: { code: 'INVALID_CATEGORY' } });

    const floatPrice = await context.app.inject({
      method: 'POST',
      url: '/api/products',
      headers: bearer(managerToken),
      payload: {
        name: 'Producto con precio flotante',
        categoryId: categoryId(0),
        priceCents: 10.5,
        station: 'kitchen',
      },
    });
    expect(floatPrice.statusCode).toBe(400);
    expect(floatPrice.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
  });

  it('hace ABM de categorías y protege las que tienen productos', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: bearer(managerToken),
      payload: { name: 'Especiales de la casa', sortOrder: 80 },
    });
    expect(create.statusCode).toBe(201);
    const category = create.json() as CategoryDto;

    const duplicate = await context.app.inject({
      method: 'POST',
      url: '/api/categories',
      headers: bearer(managerToken),
      payload: { name: 'Especiales de la casa' },
    });
    expect(duplicate.statusCode).toBe(409);

    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/categories/${category.id}`,
      headers: bearer(managerToken),
      payload: { name: 'Especiales del día', active: false },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ name: 'Especiales del día', active: false });

    const del = await context.app.inject({
      method: 'DELETE',
      url: `/api/categories/${category.id}`,
      headers: bearer(managerToken),
    });
    expect(del.statusCode).toBe(204);

    const inUse = await context.app.inject({
      method: 'DELETE',
      url: `/api/categories/${categoryId(0)}`,
      headers: bearer(managerToken),
    });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toMatchObject({ error: { code: 'CATEGORY_IN_USE' } });
  });

  it('actualiza un producto y lo saca del menú al desactivarlo', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/products',
      headers: bearer(managerToken),
      payload: {
        name: 'Tarta de calabaza',
        categoryId: categoryId(4),
        priceCents: 540000,
        station: 'kitchen',
      },
    });
    expect(create.statusCode).toBe(201);
    const product = create.json() as ProductDto;

    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/products/${product.id}`,
      headers: bearer(managerToken),
      payload: { priceCents: 590000, active: false },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ priceCents: 590000, active: false });

    const menu = await context.app.inject({
      method: 'GET',
      url: '/api/menu',
      headers: bearer(waiterToken),
    });
    const products = (menu.json() as Array<{ products: ProductDto[] }>).flatMap(
      (category) => category.products,
    );
    expect(products.some((item) => item.id === product.id)).toBe(false);
  });

  it('elimina un producto del catálogo', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/products',
      headers: bearer(managerToken),
      payload: {
        name: 'Producto temporal',
        categoryId: categoryId(5),
        priceCents: 100000,
        station: 'bar',
      },
    });
    const product = create.json() as ProductDto;

    const del = await context.app.inject({
      method: 'DELETE',
      url: `/api/products/${product.id}`,
      headers: bearer(managerToken),
    });
    expect(del.statusCode).toBe(204);

    const get = await context.app.inject({
      method: 'GET',
      url: `/api/products/${product.id}`,
      headers: bearer(managerToken),
    });
    expect(get.statusCode).toBe(404);
  });

  it('actualiza y elimina grupos de modificadores', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/modifier-groups',
      headers: bearer(managerToken),
      payload: {
        name: 'Extras de postres',
        minSelect: 0,
        maxSelect: 2,
        modifiers: [{ name: 'Dulce de leche extra', priceCents: 80000 }],
      },
    });
    expect(create.statusCode).toBe(201);
    const group = create.json() as GroupDto;

    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/modifier-groups/${group.id}`,
      headers: bearer(managerToken),
      payload: {
        name: 'Extras dulces',
        modifiers: [
          { name: 'Dulce de leche extra', priceCents: 90000 },
          { name: 'Crema', priceCents: 60000 },
        ],
      },
    });
    expect(update.statusCode).toBe(200);
    const updated = update.json() as GroupDto;
    expect(updated.name).toBe('Extras dulces');
    expect(updated.modifiers).toHaveLength(2);

    const del = await context.app.inject({
      method: 'DELETE',
      url: `/api/modifier-groups/${group.id}`,
      headers: bearer(managerToken),
    });
    expect(del.statusCode).toBe(204);
  });

  it('el seed asocia modificadores a productos conocidos', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: `/api/products/${productId(4)}`,
      headers: bearer(managerToken),
    });
    expect(response.statusCode).toBe(200);
    const product = response.json() as ProductDto;
    expect(product.name).toBe('Milanesa napolitana');
    expect(product.modifierGroups.map((group) => group.name).sort()).toEqual([
      'Extras',
      'Punto de cocción',
      'Sin ingredientes',
    ]);
  });

  it('el seed contiene los tres grupos demo', async () => {
    const response = await context.app.inject({
      method: 'GET',
      url: '/api/modifier-groups',
      headers: bearer(managerToken),
    });
    const groups = response.json() as GroupDto[];
    expect(groups.map((group) => group.name)).toEqual(
      expect.arrayContaining(['Punto de cocción', 'Sin ingredientes', 'Extras']),
    );
    expect(groups.some((group) => group.id === modifierGroupId(0))).toBe(true);
  });
});
