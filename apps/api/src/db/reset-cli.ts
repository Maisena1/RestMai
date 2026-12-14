import { rm } from 'node:fs/promises';
import { config } from '../config';
import { getDatabase, migrateDatabase } from './client';
import { seedDatabase } from './seed';

const targets = [config.databasePath, `${config.databasePath}-wal`, `${config.databasePath}-shm`];
await Promise.all(targets.map((target) => rm(target, { force: true })));

const { db } = getDatabase();
migrateDatabase(db);
const result = seedDatabase(db);

console.log(`[db:reset] Base recreada en ${config.databasePath}`);
console.log(
  `[db:reset] ${result.categories} categorías, ${result.products} productos, ${result.tables} mesas, ${result.users} usuarios, ${result.modifierGroups} grupos de modificadores.`,
);
