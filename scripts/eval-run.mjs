#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const isWin = process.platform === 'win32';
const res = spawnSync(
  isWin ? 'npx.cmd' : 'npx',
  ['vitest', 'run', 'tests/core/eval.test.ts', 'tests/ui/eval.test.tsx'],
  { encoding: 'utf8', shell: isWin },
);

process.stdout.write(res.stdout || '');
process.stderr.write(res.stderr || '');
process.exit(res.status ?? 1);
