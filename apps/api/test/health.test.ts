import { afterAll, describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@restmai/shared';
import { buildApp } from '../src/app';
import { createDatabase } from '../src/db/client';

const connection = createDatabase(':memory:');
const app = buildApp({ connection, serveWeb: false });

afterAll(async () => {
  await app.close();
  connection.sqlite.close();
});

describe('GET /health', () => {
  it('responde 200 con el estado de la base', async () => {
    const response = await app.inject({ method: 'GET', url: '/health' });
    expect(response.statusCode).toBe(200);

    const body = healthResponseSchema.parse(response.json());
    expect(body.status).toBe('ok');
    expect(body.service).toBe('restmai-api');
    expect(body.database).toMatchObject({
      status: 'ok',
      engine: 'sqlite',
      foreignKeys: true,
    });
    // Sin migraciones no hay datos de seed, pero el endpoint sigue sano.
    expect(body.seed).toBeNull();
  });

  it('expone la raíz con el link al health', async () => {
    const response = await app.inject({ method: 'GET', url: '/' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ service: 'restmai-api', health: '/health' });
  });
});
