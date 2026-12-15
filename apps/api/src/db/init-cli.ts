import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { repoRoot } from '../config';
import { closeDatabase, getDatabase, migrateDatabase } from './client';
import { hasInstalledData, initializeFirstLocation } from './init';

/**
 * Asistente de primer arranque en una compu nueva:
 * npm run setup:first
 */

/** Agrega o reemplaza una variable en .env sin tocar el resto. */
function upsertEnv(key: string, value: string): void {
  const file = path.join(repoRoot, '.env');
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const next = lines.filter((line) => line.trim() !== '' && !line.startsWith(`${key}=`));
  next.push(`${key}=${value}`);
  fs.writeFileSync(file, `${next.join('\n')}\n`, 'utf8');
}

function isValidPin(value: string): boolean {
  return /^\d{4}$/.test(value);
}

interface Prompter {
  ask: (question: string) => Promise<string>;
  close: () => void;
}

/**
 * En una terminal pregunta de a una. Si la entrada viene por pipe (instalador,
 * tests) lee las líneas ya enviadas para que el asistente sea scriptable.
 */
function createPrompter(): Prompter {
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return {
      ask: async (question) => (await rl.question(question)).trim(),
      close: () => rl.close(),
    };
  }

  const lines = fs.readFileSync(0, 'utf8').split(/\r?\n/);
  let index = 0;
  return {
    ask: async (question) => {
      process.stdout.write(question);
      if (index >= lines.length) {
        throw new Error('Se terminó la entrada antes de completar el asistente.');
      }
      return (lines[index++] ?? '').trim();
    },
    close: () => {},
  };
}

async function main(): Promise<void> {
  const prompter = createPrompter();
  const ask = prompter.ask;

  const connection = getDatabase();
  migrateDatabase(connection.db);

  try {
    if (hasInstalledData(connection.db)) {
      console.error('[setup:first] Esta base ya tiene datos instalados.');
      console.error('Usá npm run db:backup y empezá con un archivo nuevo si querés rehacerla.');
      process.exitCode = 1;
      return;
    }

    console.log('RestMai · Primer arranque\n');

    let restaurantName = '';
    while (restaurantName.length < 2) {
      restaurantName = await ask('Nombre del restaurante/café: ');
      if (restaurantName.length < 2) console.log('  → Poné al menos 2 letras.');
    }

    let ownerName = '';
    while (ownerName.length < 2) {
      ownerName = await ask('Nombre del dueño: ');
      if (ownerName.length < 2) console.log('  → Poné al menos 2 letras.');
    }

    let ownerPin = '';
    for (;;) {
      ownerPin = await ask('PIN del dueño (4 dígitos): ');
      const repeat = await ask('Repetí el PIN del dueño: ');
      if (!isValidPin(ownerPin)) {
        console.log('  → El PIN debe tener exactamente 4 dígitos.');
        continue;
      }
      if (ownerPin !== repeat) {
        console.log('  → Los PINes no coinciden. Probá de nuevo.');
        continue;
      }
      break;
    }

    const waiterName = await ask('Nombre del mozo (Enter para saltear): ');
    let waiterPin: string | null = null;
    if (waiterName) {
      for (;;) {
        waiterPin = await ask('PIN del mozo (4 dígitos): ');
        const repeat = await ask('Repetí el PIN del mozo: ');
        if (!isValidPin(waiterPin)) {
          console.log('  → El PIN debe tener exactamente 4 dígitos.');
          continue;
        }
        if (waiterPin !== repeat) {
          console.log('  → Los PINes no coinciden. Probá de nuevo.');
          continue;
        }
        break;
      }
    }

    const tablesAnswer = await ask('¿Cuántas mesas tiene el salón? [10]: ');
    const parsedTables = Number(tablesAnswer || '10');
    const tableCount =
      Number.isInteger(parsedTables) && parsedTables > 0 && parsedTables <= 100 ? parsedTables : 10;

    const result = initializeFirstLocation(connection.db, {
      restaurantName,
      ownerName,
      ownerPin,
      waiterName: waiterName || null,
      waiterPin,
      tableCount,
    });

    upsertEnv('DEFAULT_TENANT_SLUG', result.tenantSlug);

    console.log('\n[setup:first] Listo:');
    console.log(`  Local:   ${restaurantName}`);
    console.log(`  Dueño:   ${ownerName} (PIN configurado)`);
    if (waiterName) console.log(`  Mozo:    ${waiterName} (PIN configurado)`);
    console.log(`  Mesas:   ${result.tableCount}`);
    console.log('\nAbrí la app, elegí tu usuario y entrá con el PIN.');
  } finally {
    prompter.close();
    closeDatabase();
  }
}

void main().catch((error: unknown) => {
  console.error(`[setup:first] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
