import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, createTestContext, loginAs, MANAGER, WAITER, type TestContext } from './helpers';

interface TableDto {
  id: string;
  areaId: string;
  name: string;
  seats: number;
  status: string;
  openOrder: { id: string } | null;
}

interface AreaDto {
  id: string;
  name: string;
  sortOrder: number;
  tables: TableDto[];
}

let context: TestContext;
let managerToken: string;
let waiterToken: string;
let patioId: string;
let mesaId: string;
let salonId: string;

beforeAll(async () => {
  context = createTestContext();
  managerToken = await loginAs(context.app, MANAGER);
  waiterToken = await loginAs(context.app, WAITER);
});

afterAll(async () => {
  await context.close();
});

async function listAreas(): Promise<AreaDto[]> {
  const response = await context.app.inject({
    method: 'GET',
    url: '/api/tables',
    headers: bearer(waiterToken),
  });
  expect(response.statusCode).toBe(200);
  return response.json() as AreaDto[];
}

describe('salón: áreas y mesas', () => {
  it('lista las áreas con sus mesas', async () => {
    const areas = await listAreas();
    expect(areas.length).toBeGreaterThanOrEqual(2);
    const principal = areas[0];
    expect(principal?.tables.length).toBeGreaterThan(0);
    salonId = principal!.id;
  });

  it('el mozo no puede administrar el salón', async () => {
    const areas = await listAreas();
    const areaId = areas[0]!.id;
    const tableId = areas[0]!.tables[0]!.id;

    const createArea = await context.app.inject({
      method: 'POST',
      url: '/api/areas',
      headers: bearer(waiterToken),
      payload: { name: 'No permitida' },
    });
    expect(createArea.statusCode).toBe(403);

    const createTable = await context.app.inject({
      method: 'POST',
      url: '/api/tables',
      headers: bearer(waiterToken),
      payload: { name: 'Mesa prohibida', seats: 4, areaId },
    });
    expect(createTable.statusCode).toBe(403);

    const editTable = await context.app.inject({
      method: 'PATCH',
      url: `/api/tables/${tableId}`,
      headers: bearer(waiterToken),
      payload: { seats: 2 },
    });
    expect(editTable.statusCode).toBe(403);

    const deleteTable = await context.app.inject({
      method: 'DELETE',
      url: `/api/tables/${tableId}`,
      headers: bearer(waiterToken),
    });
    expect(deleteTable.statusCode).toBe(403);
  });

  it('crea, edita y valida áreas', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/areas',
      headers: bearer(managerToken),
      payload: { name: 'Patio', sortOrder: 30 },
    });
    expect(create.statusCode).toBe(201);
    const patio = create.json() as AreaDto;
    expect(patio).toMatchObject({ name: 'Patio', sortOrder: 30, tables: [] });
    patioId = patio.id;

    const duplicate = await context.app.inject({
      method: 'POST',
      url: '/api/areas',
      headers: bearer(managerToken),
      payload: { name: '  patio ' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: 'AREA_NAME_TAKEN' } });

    const edit = await context.app.inject({
      method: 'PATCH',
      url: `/api/areas/${patioId}`,
      headers: bearer(managerToken),
      payload: { name: 'Patio cubierto', sortOrder: 35 },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json()).toMatchObject({ name: 'Patio cubierto', sortOrder: 35 });

    const partialEdit = await context.app.inject({
      method: 'PATCH',
      url: `/api/areas/${patioId}`,
      headers: bearer(managerToken),
      payload: { name: 'Patio techado' },
    });
    expect(partialEdit.statusCode).toBe(200);
    expect(partialEdit.json()).toMatchObject({ name: 'Patio techado', sortOrder: 35 });

    const duplicateOnEdit = await context.app.inject({
      method: 'PATCH',
      url: `/api/areas/${patioId}`,
      headers: bearer(managerToken),
      payload: { name: (await listAreas())[0]!.name },
    });
    expect(duplicateOnEdit.statusCode).toBe(409);
    expect(duplicateOnEdit.json()).toMatchObject({ error: { code: 'AREA_NAME_TAKEN' } });

    const invalid = await context.app.inject({
      method: 'POST',
      url: '/api/areas',
      headers: bearer(managerToken),
      payload: { name: '' },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });

    const missing = await context.app.inject({
      method: 'PATCH',
      url: '/api/areas/00000000-0000-4000-8000-000000000000',
      headers: bearer(managerToken),
      payload: { name: 'Fantasma' },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'AREA_NOT_FOUND' } });
  });

  it('crea y edita mesas con validaciones', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/tables',
      headers: bearer(managerToken),
      payload: { name: 'Mesa 20', seats: 6, areaId: patioId },
    });
    expect(create.statusCode).toBe(201);
    const table = create.json() as TableDto;
    expect(table).toMatchObject({
      name: 'Mesa 20',
      seats: 6,
      areaId: patioId,
      status: 'free',
      openOrder: null,
    });
    mesaId = table.id;

    const duplicate = await context.app.inject({
      method: 'POST',
      url: '/api/tables',
      headers: bearer(managerToken),
      payload: { name: 'mesa 20', seats: 4, areaId: salonId },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: 'TABLE_NAME_TAKEN' } });

    for (const seats of [0, 51, 1.5]) {
      const invalidSeats = await context.app.inject({
        method: 'POST',
        url: '/api/tables',
        headers: bearer(managerToken),
        payload: { name: `Mesa inválida ${seats}`, seats, areaId: patioId },
      });
      expect(invalidSeats.statusCode).toBe(400);
      expect(invalidSeats.json()).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
    }

    const invalidArea = await context.app.inject({
      method: 'POST',
      url: '/api/tables',
      headers: bearer(managerToken),
      payload: {
        name: 'Mesa sin área',
        seats: 4,
        areaId: '00000000-0000-4000-8000-000000000000',
      },
    });
    expect(invalidArea.statusCode).toBe(400);
    expect(invalidArea.json()).toMatchObject({ error: { code: 'INVALID_AREA' } });

    const edit = await context.app.inject({
      method: 'PATCH',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
      payload: { name: 'Mesa 21', seats: 8, areaId: salonId },
    });
    expect(edit.statusCode).toBe(200);
    expect(edit.json()).toMatchObject({ name: 'Mesa 21', seats: 8, areaId: salonId });

    const partialEdit = await context.app.inject({
      method: 'PATCH',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
      payload: { seats: 6 },
    });
    expect(partialEdit.statusCode).toBe(200);
    expect(partialEdit.json()).toMatchObject({ name: 'Mesa 21', seats: 6, areaId: salonId });

    const duplicateOnEdit = await context.app.inject({
      method: 'PATCH',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
      payload: { name: 'Mesa 1' },
    });
    expect(duplicateOnEdit.statusCode).toBe(409);
    expect(duplicateOnEdit.json()).toMatchObject({ error: { code: 'TABLE_NAME_TAKEN' } });

    const emptyEdit = await context.app.inject({
      method: 'PATCH',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
      payload: {},
    });
    expect(emptyEdit.statusCode).toBe(400);

    const areas = await listAreas();
    const salon = areas.find((area) => area.id === salonId);
    expect(salon?.tables.some((item) => item.id === mesaId && item.seats === 6)).toBe(true);
  });

  it('no borra una mesa ocupada y permite reutilizar el nombre al archivarla', async () => {
    const open = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: mesaId, guestCount: 2 },
    });
    expect(open.statusCode).toBe(201);
    const orderId = (open.json() as { id: string }).id;

    const blocked = await context.app.inject({
      method: 'DELETE',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ error: { code: 'TABLE_OCCUPIED' } });

    const cancel = await context.app.inject({
      method: 'POST',
      url: `/api/orders/${orderId}/cancel`,
      headers: bearer(waiterToken),
    });
    expect(cancel.statusCode).toBe(204);

    const remove = await context.app.inject({
      method: 'DELETE',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
    });
    expect(remove.statusCode).toBe(204);

    const areas = await listAreas();
    const allTables = areas.flatMap((area) => area.tables);
    expect(allTables.some((item) => item.id === mesaId)).toBe(false);

    const recreate = await context.app.inject({
      method: 'POST',
      url: '/api/tables',
      headers: bearer(managerToken),
      payload: { name: 'Mesa 21', seats: 4, areaId: patioId },
    });
    expect(recreate.statusCode).toBe(201);

    const reopenArchived = await context.app.inject({
      method: 'POST',
      url: '/api/orders',
      headers: bearer(waiterToken),
      payload: { tableId: mesaId, guestCount: 2 },
    });
    expect(reopenArchived.statusCode).toBe(404);
    expect(reopenArchived.json()).toMatchObject({ error: { code: 'TABLE_NOT_FOUND' } });

    const editArchived = await context.app.inject({
      method: 'PATCH',
      url: `/api/tables/${mesaId}`,
      headers: bearer(managerToken),
      payload: { seats: 2 },
    });
    expect(editArchived.statusCode).toBe(404);
  });

  it('no borra áreas con mesas y limpia las vacías', async () => {
    const blocked = await context.app.inject({
      method: 'DELETE',
      url: `/api/areas/${patioId}`,
      headers: bearer(managerToken),
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ error: { code: 'AREA_NOT_EMPTY' } });

    const create = await context.app.inject({
      method: 'POST',
      url: '/api/areas',
      headers: bearer(managerToken),
      payload: { name: 'Vereda' },
    });
    expect(create.statusCode).toBe(201);
    const emptyId = (create.json() as AreaDto).id;

    const remove = await context.app.inject({
      method: 'DELETE',
      url: `/api/areas/${emptyId}`,
      headers: bearer(managerToken),
    });
    expect(remove.statusCode).toBe(204);

    const again = await context.app.inject({
      method: 'DELETE',
      url: `/api/areas/${emptyId}`,
      headers: bearer(managerToken),
    });
    expect(again.statusCode).toBe(404);
    expect(again.json()).toMatchObject({ error: { code: 'AREA_NOT_FOUND' } });

    const removeTable = await context.app.inject({
      method: 'DELETE',
      url: '/api/tables/00000000-0000-4000-8000-000000000000',
      headers: bearer(managerToken),
    });
    expect(removeTable.statusCode).toBe(404);
    expect(removeTable.json()).toMatchObject({ error: { code: 'TABLE_NOT_FOUND' } });
  });
});
