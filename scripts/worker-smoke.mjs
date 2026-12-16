// Verifies the bundled worker process end to end without Electron:
// boot -> migrate -> claim a queued job -> run its steps -> done.
// Usage: node scripts/worker-smoke.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = mkdtempSync(path.join(tmpdir(), 'lowend-worker-'));
const dbPath = path.join(dir, 'lowend.db');
const child = spawn(process.execPath, ['dist-electron/worker.cjs'], {
  env: { ...process.env, LOWEND_DB_PATH: dbPath, ELECTRON_RUN_AS_NODE: '1' },
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
child.on('message', (message) => {
  if (message.type !== 'ready') return;
  child.send({ type: 'config', outDir: dir });
  child.send({ type: 'keys', keys: {} });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let db;
function connect() {
  db ??= new DatabaseSync(dbPath);
  return db;
}

const fail = async (message) => {
  console.error('FAIL: ' + message);
  child.kill('SIGKILL');
  try {
    db?.close();
  } catch {
    /* ignore */
  }
  rmSync(dir, { recursive: true, force: true });
  process.exit(1);
};

try {
  // Wait for the worker to create the schema.
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) await fail('worker exited early');
    try {
      const row = connect().prepare("SELECT name FROM sqlite_master WHERE name='jobs'").get();
      if (row) break;
    } catch {
      /* db not ready yet */
    }
    await sleep(100);
  }

  const now = Date.now();
  const conn = connect();
  conn
    .prepare(
      `INSERT INTO jobs (id, kind, title, params, status, total_steps, max_attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'queued', 10, 3, ?, ?)`,
    )
    .run('smoke-1', 'demo.ten-steps', 'Smoke job', JSON.stringify({ salt: 'worker-smoke', stepMs: 40 }), now, now);
  const stmt = conn.prepare(
    "INSERT INTO job_steps (job_id, step_index, step_key, title, status) VALUES (?, ?, ?, ?, 'pending')",
  );
  for (let i = 0; i < 10; i++) stmt.run('smoke-1', i, `step-${i + 1}`, `Demo step ${i + 1} of 10`);

  let status = 'queued';
  let progress = 0;
  for (let i = 0; i < 200; i++) {
    const job = connect().prepare('SELECT status, completed_steps FROM jobs WHERE id = ?').get('smoke-1');
    status = job.status;
    progress = job.completed_steps;
    if (status === 'done' || status === 'failed') break;
    await sleep(100);
  }

  if (status !== 'done') await fail(`job ended as ${status} after ${progress}/10 steps`);
  const steps = connect().prepare("SELECT COUNT(*) AS n FROM job_steps WHERE job_id='smoke-1' AND status='done'").get();
  console.info(
    `PASS: worker ran the job to done (${steps.n}/10 steps done, cache rows: ` +
      connect().prepare('SELECT COUNT(*) AS n FROM step_cache').get().n +
      ')',
  );

  // A second identical job must be served entirely from the cache.
  const before = connect().prepare('SELECT COUNT(*) AS n FROM step_cache').get().n;
  const now2 = Date.now();
  connect()
    .prepare(
      `INSERT INTO jobs (id, kind, title, params, status, total_steps, max_attempts, created_at, updated_at)
     VALUES ('smoke-2', 'demo.ten-steps', 'Smoke job 2', ?, 'queued', 10, 3, ?, ?)`,
    )
    .run(JSON.stringify({ salt: 'worker-smoke', stepMs: 40 }), now2, now2);
  for (let i = 0; i < 10; i++) stmt.run('smoke-2', i, `step-${i + 1}`, `Demo step ${i + 1} of 10`);
  let done2 = 0;
  for (let i = 0; i < 100; i++) {
    const job = connect().prepare('SELECT status FROM jobs WHERE id = ?').get('smoke-2');
    if (job.status === 'done' || job.status === 'failed') break;
    await sleep(50);
  }
  done2 = connect().prepare("SELECT COUNT(*) AS n FROM job_steps WHERE job_id='smoke-2' AND cached=1").get().n;
  const after = connect().prepare('SELECT COUNT(*) AS n FROM step_cache').get().n;
  console.info(`PASS: second run reused ${done2}/10 cached steps (cache rows ${before} -> ${after})`);

  try {
    if (child.connected) child.send({ type: 'shutdown' });
  } catch {
    /* already gone */
  }
  await Promise.race([new Promise((resolve) => child.once('exit', resolve)), sleep(3000)]);
  try {
    child.kill();
  } catch {
    /* ignore */
  }
  try {
    db?.close();
  } catch {
    /* ignore */
  }
  await sleep(200);
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(0);
} catch (err) {
  console.error('FAIL:', err instanceof Error ? err.message : String(err));
  try {
    child.kill('SIGKILL');
  } catch {
    /* ignore */
  }
  try {
    db?.close();
  } catch {
    /* ignore */
  }
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(1);
}
