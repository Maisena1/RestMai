import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDatabase, migrateDatabase } from '../src/db/client';
import { seedDatabase } from '../src/db/seed';

const tempDirs: string[] = [];

async function tempDatabasePath(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'restmai-'));
  tempDirs.push(dir);
  return path.join(dir, `${randomUUID()}.db`);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('SQLite', () => {
  it('activa WAL y foreign_keys', async () => {
    const connection = createDatabase(await tempDatabasePath());
    expect(connection.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(connection.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(connection.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    connection.sqlite.close();
  });

  it('aplica migraciones y carga el seed sin duplicar', async () => {
    const connection = createDatabase(await tempDatabasePath());
    migrateDatabase(connection.db);

    const first = seedDatabase(connection.db);
    expect(first).toEqual({
      categories: 7,
      products: 20,
      tables: 10,
      users: 5,
      modifierGroups: 3,
    });

    const second = seedDatabase(connection.db);
    expect(second).toEqual(first);

    connection.sqlite.close();
  });

  it('respeta las claves foráneas', async () => {
    const connection = createDatabase(await tempDatabasePath());
    migrateDatabase(connection.db);

    expect(() =>
      connection.sqlite
        .prepare('INSERT INTO categories (id, tenant_id, name) VALUES (?, ?, ?)')
        .run(randomUUID(), randomUUID(), 'Categoría huérfana'),
    ).toThrow(/FOREIGN KEY/);

    connection.sqlite.close();
  });
});
