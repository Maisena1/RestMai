import { config } from '../config';
import { getDatabase, migrateDatabase } from './client';

const { db } = getDatabase();
migrateDatabase(db);
console.log(`[db:migrate] Migraciones aplicadas en ${config.databasePath}`);
