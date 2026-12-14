import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { createDatabase, migrateDatabase, type DatabaseConnection } from '../src/db/client';
import { seedDatabase, type SeedResult } from '../src/db/seed';
import { DEMO_USERS, userId } from '../src/db/seed-data';

export interface TestContext {
  app: FastifyInstance;
  connection: DatabaseConnection;
  seed: SeedResult;
  close: () => Promise<void>;
}

export function createTestContext(): TestContext {
  const connection = createDatabase(':memory:');
  migrateDatabase(connection.db);
  const seed = seedDatabase(connection.db);
  const app = buildApp({ connection });

  return {
    app,
    connection,
    seed,
    close: async () => {
      await app.close();
      connection.sqlite.close();
    },
  };
}

export type DemoUserIndex = 0 | 1 | 2 | 3 | 4;

export const OWNER = 0;
export const MANAGER = 1;
export const WAITER = 2;
export const KITCHEN = 3;
export const CASHIER = 4;

export async function loginAs(app: FastifyInstance, userIndex: DemoUserIndex): Promise<string> {
  const user = DEMO_USERS[userIndex];
  if (!user) throw new Error(`Usuario demo inexistente: ${userIndex}`);

  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { userId: userId(userIndex), pin: user.pin },
  });

  if (response.statusCode !== 200) {
    throw new Error(`Login falló para ${user.name}: ${response.body}`);
  }
  return (response.json() as { token: string }).token;
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}
