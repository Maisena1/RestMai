import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BillSummary, Ingredient, Recipe, StockMovement } from '@restmai/shared';
import { productId, tableId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  CASHIER,
  KITCHEN,
  MANAGER,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let managerToken: string;
let waiterToken: string;
let kitchenToken: string;
let cashierToken: string;
let carneId: string;
let panId: string;
let orderId: string;

interface MovementResultDto {
  ingredient: Ingredient;
  movement: StockMovement;
}

async function createIngredient(payload: {
  name: string;
  unit: 'unit' | 'g' | 'ml';
  minQty: number;
}) {
  const response = await context.app.inject({
    method: 'POST',
    url: '/api/ingredients',
    headers: bearer(managerToken),
    payload,
  });
  expect(response.statusCode).toBe(201);
  return response.json() as Ingredient;
}

async function move(
  ingredientId: string,
  payload: { kind: string; quantity: number; unitCostCents?: number; notes?: string },
) {
  return context.app.inject({
    method: 'POST',
    url: `/api/ingredients/${ingredientId}/movements`,
    headers: bearer(managerToken),
    payload,
  });
}

async function listIngredients(): Promise<Ingredient[]> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/ingredients',
    headers: bearer(managerToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as Ingredient[];
}

async function payOrder(): Promise<void> {
  const billResponse = await context.app.inject({
    method: 'GET',
    url: `/api/orders/${orderId}/bill`,
    headers: bearer(cashierToken),
  });
  const bill = billResponse.json() as BillSummary;
  const payment = await context.app.inject({
    method: 'POST',
    url: `/api/orders/${orderId}/payments`,
    headers: bearer(cashierToken),
    payload: { method: 'cash', amountCents: bill.dueCents },
  });
  expect(payment.statusCode).toBe(200);
  expect((payment.json() as { closed: boolean }).closed).toBe(true);
}

beforeAll(async () => {
  context = createTestContext();
  managerToken = await loginAs(context.app, MANAGER);
  waiterToken = await loginAs(context.app, WAITER);
  kitchenToken = await loginAs(context.app, KITCHEN);
  cashierToken = await loginAs(context.app, CASHIER);
});

afterAll(async () => {
  await context.close();
});

describe('stock y recetas', () => {
  it('respeta los permisos de stock', async () => {
    const waiterList = await context.app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: bearer(waiterToken),
    });
    expect(waiterList.statusCode).toBe(403);

    const kitchenList = await context.app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: bearer(kitchenToken),
    });
    expect(kitchenList.statusCode).toBe(200);

    const kitchenCreate = await context.app.inject({
      method: 'POST',
      url: '/api/ingredients',
      headers: bearer(kitchenToken),
      payload: { name: 'No permitido', unit: 'unit', minQty: 1 },
    });
    expect(kitchenCreate.statusCode).toBe(403);

    const cashierList = await context.app.inject({
      method: 'GET',
      url: '/api/ingredients',
      headers: bearer(cashierToken),
    });
    expect(cashierList.statusCode).toBe(200);
  });

  it('crea insumos y valida nombre único', async () => {
    const carne = await createIngredient({ name: 'Carne', unit: 'g', minQty: 500 });
    expect(carne).toMatchObject({ name: 'Carne', unit: 'g', stockQty: 0, minQty: 500 });
    carneId = carne.id;

    const pan = await createIngredient({ name: 'Pan', unit: 'unit', minQty: 10 });
    panId = pan.id;

    const duplicate = await context.app.inject({
      method: 'POST',
      url: '/api/ingredients',
      headers: bearer(managerToken),
      payload: { name: 'Carne', unit: 'g', minQty: 1 },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: 'INGREDIENT_NAME_TAKEN' } });

    const invalid = await context.app.inject({
      method: 'POST',
      url: '/api/ingredients',
      headers: bearer(managerToken),
      payload: { name: 'x', unit: 'g', minQty: 1 },
    });
    expect(invalid.statusCode).toBe(400);

    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/ingredients/${carneId}`,
      headers: bearer(managerToken),
      payload: { minQty: 600 },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ minQty: 600 });
  });

  it('registra compras, mermas, ajustes y conteos', async () => {
    const purchase = await move(carneId, {
      kind: 'purchase',
      quantity: 1000,
      unitCostCents: 250,
    });
    expect(purchase.statusCode).toBe(201);
    expect((purchase.json() as MovementResultDto).ingredient).toMatchObject({
      stockQty: 1000,
      costCents: 250,
    });

    const waste = await move(carneId, { kind: 'waste', quantity: 100, notes: 'Se echó a perder' });
    expect((waste.json() as MovementResultDto).ingredient.stockQty).toBe(900);

    const adjustment = await move(carneId, { kind: 'adjustment', quantity: 50 });
    expect((adjustment.json() as MovementResultDto).ingredient.stockQty).toBe(950);

    const count = await move(carneId, { kind: 'count', quantity: 940, notes: 'Conteo semanal' });
    const counted = count.json() as MovementResultDto;
    expect(counted.ingredient.stockQty).toBe(940);
    expect(counted.movement.quantityDelta).toBe(-10);

    const invalidCount = await move(carneId, { kind: 'count', quantity: -1 });
    expect(invalidCount.statusCode).toBe(400);

    const zeroPurchase = await move(carneId, { kind: 'purchase', quantity: 0 });
    expect(zeroPurchase.statusCode).toBe(400);

    await move(panId, { kind: 'purchase', quantity: 20 });

    const movements = await context.app.inject({
      method: 'GET',
      url: `/api/ingredients/${carneId}/movements`,
      headers: bearer(managerToken),
    });
    expect(movements.statusCode).toBe(200);
    const list = movements.json() as StockMovement[];
    expect(list.map((movement) => movement.kind).sort()).toEqual([
      'adjustment',
      'count',
      'purchase',
      'waste',
    ]);
  });

  it('arma la receta de un producto y valida duplicados', async () => {
    const save = await context.app.inject({
      method: 'PUT',
      url: `/api/products/${productId(0)}/recipe`,
      headers: bearer(managerToken),
      payload: {
        items: [
          { ingredientId: carneId, quantity: 100 },
          { ingredientId: panId, quantity: 1 },
        ],
      },
    });
    expect(save.statusCode).toBe(200);
    const recipe = save.json() as Recipe;
    expect(recipe.productName).toBe('Empanadas de carne (3 unidades)');
    expect(recipe.items).toHaveLength(2);

    const duplicate = await context.app.inject({
      method: 'PUT',
      url: `/api/products/${productId(0)}/recipe`,
      headers: bearer(managerToken),
      payload: {
        items: [
          { ingredientId: carneId, quantity: 100 },
          { ingredientId: carneId, quantity: 50 },
        ],
      },
    });
    expect(duplicate.statusCode).toBe(400);
    expect(duplicate.json()).toMatchObject({ error: { code: 'DUPLICATE_INGREDIENT' } });

    const missing = await context.app.inject({
      method: 'PUT',
      url: `/api/products/${productId(0)}/recipe`,
      headers: bearer(managerToken),
      payload: {
        items: [{ ingredientId: '00000000-0000-4000-8000-000000000099', quantity: 1 }],
      },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('descuenta insumos al cobrar la mesa y los devuelve al deshacer el pago', async () => {
    const open = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: tableId(0), guestCount: 2 },
    });
    orderId = (open.json() as { id: string }).id;

    const add = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/items`,
      headers: bearer(waiterToken),
      payload: { productId: productId(0), quantity: 3 },
    });
    expect(add.statusCode).toBe(200);

    const send = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/send`,
      headers: bearer(waiterToken),
    });
    expect(send.statusCode).toBe(200);

    await context.app.inject({
      method: 'POST',
      url: '/api/cash/open',
      headers: bearer(cashierToken),
      payload: { openingCents: 0 },
    });

    await payOrder();
    let ingredients = await listIngredients();
    expect(ingredients.find((item) => item.id === carneId)).toMatchObject({
      stockQty: 640, // 940 - 3 × 100 g
      consumed14d: 300,
    });
    expect(ingredients.find((item) => item.id === panId)?.stockQty).toBe(17); // 20 - 3

    // Reintentar el cobro no vuelve a descontar.
    const closedAgain = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/payments`,
      headers: bearer(cashierToken),
      payload: { method: 'cash', amountCents: 100 },
    });
    expect(closedAgain.statusCode).toBe(409);

    const bill = await context.app.inject({
      method: 'GET',
      url: `/api/orders/${orderId}/bill`,
      headers: bearer(cashierToken),
    });
    const paymentId = (bill.json() as BillSummary).payments[0]!.id;
    const remove = await context.app.inject({
      method: 'DELETE',
      url: `/api/orders/${orderId}/payments/${paymentId}`,
      headers: bearer(cashierToken),
    });
    expect(remove.statusCode).toBe(200);

    ingredients = await listIngredients();
    expect(ingredients.find((item) => item.id === carneId)?.stockQty).toBe(940);
    expect(ingredients.find((item) => item.id === panId)?.stockQty).toBe(20);

    await payOrder();
    ingredients = await listIngredients();
    expect(ingredients.find((item) => item.id === carneId)?.stockQty).toBe(640);
  });

  it('alerta stock bajo con sugerencia según las ventas', async () => {
    const update = await context.app.inject({
      method: 'PATCH',
      url: `/api/ingredients/${carneId}`,
      headers: bearer(managerToken),
      payload: { minQty: 700 },
    });
    expect(update.statusCode).toBe(200);
    const carne = update.json() as Ingredient;
    expect(carne.lowStock).toBe(true);
    expect(carne.consumed14d).toBe(300);
    // Promedio 14 días: 300 / 14 × 7 ≈ 150 por semana; ya hay 640 → sugiere por el mínimo.
    expect(carne.suggestedQty).toBe(700 - 640);

    const list = await listIngredients();
    expect(list.filter((item) => item.lowStock).map((item) => item.id)).toContain(carneId);
  });

  it('protege el borrado de insumos usados o con movimientos', async () => {
    const inRecipe = await context.app.inject({
      method: 'DELETE',
      url: `/api/ingredients/${carneId}`,
      headers: bearer(managerToken),
    });
    expect(inRecipe.statusCode).toBe(409);
    expect(inRecipe.json()).toMatchObject({ error: { code: 'INGREDIENT_IN_USE' } });

    const withMovements = await context.app.inject({
      method: 'DELETE',
      url: `/api/ingredients/${panId}`,
      headers: bearer(managerToken),
    });
    expect(withMovements.statusCode).toBe(409);

    const disposable = await createIngredient({
      name: 'Descartable',
      unit: 'unit',
      minQty: 0,
    });
    await move(disposable.id, { kind: 'purchase', quantity: 1 });
    const blocked = await context.app.inject({
      method: 'DELETE',
      url: `/api/ingredients/${disposable.id}`,
      headers: bearer(managerToken),
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ error: { code: 'INGREDIENT_HAS_MOVEMENTS' } });

    const temporary = await createIngredient({ name: 'Temporal', unit: 'unit', minQty: 0 });
    const removed = await context.app.inject({
      method: 'DELETE',
      url: `/api/ingredients/${temporary.id}`,
      headers: bearer(managerToken),
    });
    expect(removed.statusCode).toBe(204);
  });
});
