#!/usr/bin/env node
/**
 * Levanta todos los servicios del monorepo con un solo comando.
 *
 * Los procesos se detectan por la existencia de su package.json: así, cuando
 * se agregue `apps/print-agent` en la Fase 4, se suma solo a `dev:all` sin
 * tocar este script ni el package.json raíz.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import concurrently from 'concurrently';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @type {{ name: string, prefixColor: string, command: string }[]} */
const commands = [
  { name: 'api', prefixColor: 'cyan', command: 'npm run dev:api' },
  { name: 'web', prefixColor: 'magenta', command: 'npm run dev:web' },
];

const printAgentPackage = path.join(rootDir, 'apps', 'print-agent', 'package.json');
if (existsSync(printAgentPackage)) {
  commands.push({ name: 'agent', prefixColor: 'yellow', command: 'npm run dev:agent' });
} else {
  console.log('[dev:all] print-agent todavía no existe: se suma automáticamente en la Fase 4.');
}

console.log(`[dev:all] Iniciando ${commands.map((c) => c.name).join(', ')}...`);

const { result } = concurrently(commands, {
  prefix: 'name',
  prefixColors: ['cyan', 'magenta', 'yellow'],
  killOthersOn: ['failure'],
  restartTolerance: 500,
  timings: false,
});

try {
  await result;
  process.exit(0);
} catch {
  console.error('[dev:all] Un proceso falló. Se detuvieron todos los servicios.');
  process.exit(1);
}
