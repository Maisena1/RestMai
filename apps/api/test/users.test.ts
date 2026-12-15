import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LocationSettings, UserSummary } from '@restmai/shared';
import { DEMO_USERS, userId } from '../src/db/seed-data';
import {
  bearer,
  createTestContext,
  loginAs,
  MANAGER,
  OWNER,
  PROGRAMMER,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let programmerToken: string;
let managerToken: string;
let ownerToken: string;
let waiterToken: string;

beforeAll(async () => {
  context = createTestContext();
  programmerToken = await loginAs(context.app, PROGRAMMER);
  managerToken = await loginAs(context.app, MANAGER);
  ownerToken = await loginAs(context.app, OWNER);
  waiterToken = await loginAs(context.app, WAITER);
});

afterAll(async () => {
  await context.close();
});

describe('administración de usuarios', () => {
  it('solo el programador puede listar usuarios', async () => {
    const programmer = await context.app.inject({
      method: 'GET',
      url: '/api/users',
      headers: bearer(programmerToken),
    });
    expect(programmer.statusCode).toBe(200);
    const list = programmer.json() as UserSummary[];
    expect(list).toHaveLength(DEMO_USERS.length);
    expect(list.map((user) => user.name)).toContain('Sofía Ruiz');

    for (const token of [ownerToken, managerToken, waiterToken]) {
      const denied = await context.app.inject({
        method: 'GET',
        url: '/api/users',
        headers: bearer(token),
      });
      expect(denied.statusCode).toBe(403);
    }
  });

  it('resetea el PIN de un usuario que lo olvidó', async () => {
    const target = userId(WAITER);
    const reset = await context.app.inject({
      method: 'PATCH',
      url: `/api/users/${target}/pin`,
      headers: bearer(programmerToken),
      payload: { pin: '1111' },
    });
    expect(reset.statusCode).toBe(200);
    expect((reset.json() as UserSummary).name).toContain('Lucía');

    const oldPin = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { userId: target, pin: DEMO_USERS[WAITER]!.pin },
    });
    expect(oldPin.statusCode).toBe(401);

    const newPin = await context.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { userId: target, pin: '1111' },
    });
    expect(newPin.statusCode).toBe(200);

    // El dueño tampoco puede resetear PINs: es tarea del programador.
    const ownerReset = await context.app.inject({
      method: 'PATCH',
      url: `/api/users/${userId(OWNER)}/pin`,
      headers: bearer(ownerToken),
      payload: { pin: '2222' },
    });
    expect(ownerReset.statusCode).toBe(403);
  });

  it('valida el PIN y el usuario', async () => {
    const short = await context.app.inject({
      method: 'PATCH',
      url: `/api/users/${userId(WAITER)}/pin`,
      headers: bearer(programmerToken),
      payload: { pin: '123' },
    });
    expect(short.statusCode).toBe(400);

    const missing = await context.app.inject({
      method: 'PATCH',
      url: '/api/users/00000000-0000-4000-8000-000000000099/pin',
      headers: bearer(programmerToken),
      payload: { pin: '1234' },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'USER_NOT_FOUND' } });
  });
});

describe('configuración del local', () => {
  it('guarda el modo de servicio Lite o Completo', async () => {
    const initial = await context.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: bearer(managerToken),
    });
    expect(initial.statusCode).toBe(200);
    expect((initial.json() as LocationSettings).serviceMode).toBe('full');

    const update = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { serviceMode: 'lite' },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ serviceMode: 'lite', prepTargetMinutes: 15 });

    const read = await context.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: bearer(managerToken),
    });
    expect((read.json() as LocationSettings).serviceMode).toBe('lite');

    const invalid = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { serviceMode: 'mediano' },
    });
    expect(invalid.statusCode).toBe(400);

    const empty = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: {},
    });
    expect(empty.statusCode).toBe(400);
  });

  it('solo dueño y encargado cambian la configuración', async () => {
    const denied = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(waiterToken),
      payload: { serviceMode: 'full' },
    });
    expect(denied.statusCode).toBe(403);
  });

  it('guarda el nombre del restaurante que va al comprobante', async () => {
    const update = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { name: 'Café Central' },
    });
    expect(update.statusCode).toBe(200);
    expect(update.json()).toMatchObject({ locationName: 'Café Central' });

    const read = await context.app.inject({
      method: 'GET',
      url: '/api/settings',
      headers: bearer(managerToken),
    });
    expect((read.json() as LocationSettings).locationName).toBe('Café Central');

    const tooShort = await context.app.inject({
      method: 'PATCH',
      url: '/api/settings',
      headers: bearer(managerToken),
      payload: { name: 'X' },
    });
    expect(tooShort.statusCode).toBe(400);
  });
});
