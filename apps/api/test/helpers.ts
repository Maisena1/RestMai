import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { createDatabase, migrateDatabase, type DatabaseConnection } from '../src/db/client';
import { seedDatabase, type SeedResult } from '../src/db/seed';
import { DEMO_USERS, userId } from '../src/db/seed-data';
import { RealtimeHub } from '../src/realtime/hub';
import type { PrinterDriver } from '../src/printing/driver';

export interface TestContext {
  app: FastifyInstance;
  connection: DatabaseConnection;
  seed: SeedResult;
  realtime: RealtimeHub;
  close: () => Promise<void>;
}

export interface TestContextOptions {
  printerDriver?: PrinterDriver;
}

export function createTestContext(
  realtime = new RealtimeHub(),
  options: TestContextOptions = {},
): TestContext {
  const connection = createDatabase(':memory:');
  migrateDatabase(connection.db);
  const seed = seedDatabase(connection.db);
  const app = buildApp({
    connection,
    realtime,
    serveWeb: false,
    ...(options.printerDriver ? { printerDriver: options.printerDriver } : {}),
  });

  return {
    app,
    connection,
    seed,
    realtime,
    close: async () => {
      await app.close();
      connection.sqlite.close();
    },
  };
}

export type DemoUserIndex = 0 | 1 | 2 | 3 | 4 | 5;

export const OWNER = 0;
export const MANAGER = 1;
export const WAITER = 2;
export const KITCHEN = 3;
export const CASHIER = 4;
export const PROGRAMMER = 5;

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
