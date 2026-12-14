import { config } from '../config';
import { getDatabase, migrateDatabase } from './client';
import { seedDatabase } from './seed';

const { db } = getDatabase();
migrateDatabase(db);
const result = seedDatabase(db);

console.log(`[db:seed] Local demo cargado en ${config.databasePath}`);
console.log(
  `[db:seed] ${result.categories} categorías, ${result.products} productos, ${result.tables} mesas, ${result.users} usuarios, ${result.modifierGroups} grupos de modificadores.`,
);
