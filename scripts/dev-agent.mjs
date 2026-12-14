#!/usr/bin/env node
/**
 * Punto de entrada estable para `npm run dev:agent`.
 * Hasta la Fase 4 el servicio de impresión no existe: avisamos y salimos bien,
 * sin romper `dev:all`.
 */
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const agentPackage = path.join(rootDir, 'apps', 'print-agent', 'package.json');

if (!existsSync(agentPackage)) {
  console.log(
    '[dev:agent] El servicio de impresión todavía no existe. Se implementa en la Fase 4.',
  );
  process.exit(0);
}

const child = spawn('npm', ['run', 'dev', '--workspace', '@restmai/print-agent'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

child.on('exit', (code) => process.exit(code ?? 0));
