#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const capUsd = process.env.LOWEND_SPENDING_CAP_USD || '1.00';
console.log(`Running Lowend AI Video Soak Test Suite (hard spending cap: $${capUsd})...`);

const isWin = process.platform === 'win32';
const res = spawnSync(
  isWin ? 'npx.cmd' : 'npx',
  ['vitest', 'run', 'tests/soak/soak.test.ts'],
  {
    env: { ...process.env, LOWEND_SPENDING_CAP_USD: capUsd },
    encoding: 'utf8',
    shell: isWin,
  },
);

process.stdout.write(res.stdout || '');
process.stderr.write(res.stderr || '');

const records = [];
for (const line of (res.stdout || '').split(/\r?\n/)) {
  const idx = line.indexOf('SOAK_RECORD=');
  if (idx !== -1) {
    try {
      records.push(JSON.parse(line.slice(idx + 'SOAK_RECORD='.length)));
    } catch {
      /* ignore */
    }
  }
}

if (records.length > 0) {
  console.log('\n=== SOAK SUMMARY ===');
  for (const r of records) {
    console.log(
      `${r.profile}: ${r.durationMs}ms | est=$${r.estimatedUsd} | actual=$${r.actualUsd} | err=${r.accuracyErrorPct}% | failures=${r.failures} | retries=${r.retries} | RSS=${r.rssMb}MB`,
    );
  }
}

process.exit(res.status ?? 1);
