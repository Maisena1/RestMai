import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UserSummary } from '@restmai/shared';
import {
  bearer,
  createTestContext,
  loginAs,
  OWNER,
  PROGRAMMER,
  WAITER,
  type TestContext,
} from './helpers';

let context: TestContext;
let ownerToken: string;
let waiterToken: string;
let programmerToken: string;
let createdId: string;

beforeAll(async () => {
  context = createTestContext();
  ownerToken = await loginAs(context.app, OWNER);
  waiterToken = await loginAs(context.app, WAITER);
  programmerToken = await loginAs(context.app, PROGRAMMER);
});

afterAll(async () => {
  await context.close();
});

async function login(userId: string, pin: string) {
  return context.app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { userId, pin },
  });
}

describe('personal del local', () => {
  it('solo el dueño o encargado administra el personal', async () => {
    const waiterList = await context.app.inject({
      method: 'GET',
      url: '/api/staff',
      headers: bearer(waiterToken),
    });
    expect(waiterList.statusCode).toBe(403);

    const ownerList = await context.app.inject({
      method: 'GET',
      url: '/api/staff',
      headers: bearer(ownerToken),
    });
    expect(ownerList.statusCode).toBe(200);
    expect((ownerList.json() as UserSummary[]).every((user) => user.role !== 'owner')).toBe(true);
  });

  it('el dueño agrega un mozo con su PIN y puede cambiarlo', async () => {
    const create = await context.app.inject({
      method: 'POST',
      url: '/api/staff',
      headers: bearer(ownerToken),
      payload: { name: 'Pedro Gómez', role: 'waiter', pin: '4321' },
    });
    expect(create.statusCode).toBe(201);
    const created = create.json() as UserSummary;
    createdId = created.id;
    expect(created).toMatchObject({ name: 'Pedro Gómez', role: 'waiter', active: true });

    const loginPedro = await login(createdId, '4321');
    expect(loginPedro.statusCode).toBe(200);

    const reset = await context.app.inject({
      method: 'PATCH',
      url: `/api/staff/${createdId}/pin`,
      headers: bearer(ownerToken),
      payload: { pin: '5555' },
    });
    expect(reset.statusCode).toBe(200);

    const oldPin = await login(createdId, '4321');
    expect(oldPin.statusCode).toBe(401);
    const newPin = await login(createdId, '5555');
    expect(newPin.statusCode).toBe(200);

    const deactivate = await context.app.inject({
      method: 'PATCH',
      url: `/api/staff/${createdId}`,
      headers: bearer(ownerToken),
      payload: { active: false },
    });
    expect(deactivate.statusCode).toBe(200);
    expect(deactivate.json()).toMatchObject({ active: false });

    const inactiveLogin = await login(createdId, '5555');
    expect(inactiveLogin.statusCode).toBe(401);
  });

  it('no toca cuentas de dueño ni del programador', async () => {
    const users = await context.app.inject({
      method: 'GET',
      url: '/api/users',
      headers: bearer(programmerToken),
    });
    const list = users.json() as UserSummary[];
    const owner = list.find((user) => user.role === 'owner')!;
    const programmer = list.find((user) => user.role === 'programmer')!;

    for (const target of [owner, programmer]) {
      const response = await context.app.inject({
        method: 'PATCH',
        url: `/api/staff/${target.id}/pin`,
        headers: bearer(ownerToken),
        payload: { pin: '1111' },
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ error: { code: 'NOT_STAFF' } });
    }
  });

  it('valida los datos del personal', async () => {
    const shortPin = await context.app.inject({
      method: 'POST',
      url: '/api/staff',
      headers: bearer(ownerToken),
      payload: { name: 'Ana', role: 'waiter', pin: '12' },
    });
    expect(shortPin.statusCode).toBe(400);

    const badRole = await context.app.inject({
      method: 'POST',
      url: '/api/staff',
      headers: bearer(ownerToken),
      payload: { name: 'Ana', role: 'owner', pin: '1234' },
    });
    expect(badRole.statusCode).toBe(400);
  });
});
