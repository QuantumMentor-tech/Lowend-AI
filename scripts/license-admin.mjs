#!/usr/bin/env node
// Offline licencing admin tool. Never shipped with the app.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const home = os.homedir();
const adminDir = process.env.LOWEND_LICENSE_ADMIN_DIR || path.join(home, '.lowend-license');
const privatePath = process.env.LOWEND_LICENSE_PRIVATE_KEY || path.join(adminDir, 'private.pem');
const logPath = path.join(adminDir, 'issued.jsonl');

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function ensureKey() {
  fs.mkdirSync(adminDir, { recursive: true });
  if (fs.existsSync(privatePath)) return;
  const pair = generateKeyPairSync('ed25519');
  fs.writeFileSync(privatePath, pair.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  console.info(`Generated private key at ${privatePath} (never commit this file).`);
}

function publicInfo() {
  if (!fs.existsSync(privatePath)) fail('No private key. Run: node scripts/license-admin.mjs keygen');
  const key = createPrivateKey(fs.readFileSync(privatePath));
  const der = createPublicKey(key).export({ format: 'der', type: 'spki' });
  const raw = der.subarray(der.length - 32);
  console.info(`publicRawHex=${raw.toString('hex')}`);
  console.info(`publicRawBase64url=${raw.toString('base64url')}`);
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: 'string' },
    tier: { type: 'string', default: 'pro' },
    expires: { type: 'string' },
    machine: { type: 'string' },
    'max-transfers': { type: 'string' },
  },
});
const command = positionals[0];

if (command === 'keygen') {
  ensureKey();
  publicInfo();
} else if (command === 'public') {
  publicInfo();
} else if (command === 'issue') {
  ensureKey();
  if (!values.email) fail('--email is required');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email)) fail('A valid email is required');
  if (values.tier !== 'pro' && values.tier !== 'team') fail('--tier must be pro or team');
  if (values.expires && !/^\d{4}-\d{2}-\d{2}$/.test(values.expires)) fail('--expires must be YYYY-MM-DD');
  const payload = {
    email: values.email,
    tier: values.tier,
    issued: new Date().toISOString().slice(0, 10),
    expires: values.expires ?? null,
  };
  if (values.machine) payload.machine = values.machine;
  if (values['max-transfers']) payload.maxTransfers = Number(values['max-transfers']);
  const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const privateKey = createPrivateKey(fs.readFileSync(privatePath));
  const signature = sign(null, payloadBytes, privateKey);
  const key = Buffer.concat([payloadBytes, signature]).toString('base64url');
  const fingerprint = createHash('sha256').update(key).digest('hex');
  fs.appendFileSync(
    logPath,
    `${JSON.stringify({ at: new Date().toISOString(), fingerprint, payload, key })}\n`,
    'utf8',
  );
  console.info(`licence=${key}`);
  console.info(`fingerprint=${fingerprint}`);
  console.info(`logged=${logPath}`);
} else if (command === 'list') {
  if (!fs.existsSync(logPath)) {
    console.info('No licences issued yet.');
    process.exit(0);
  }
  for (const line of fs.readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean)) {
    const entry = JSON.parse(line);
    console.info(`${entry.at}  ${entry.payload.email}  ${entry.payload.tier}  ${entry.fingerprint}`);
  }
} else {
  console.info(`Usage:
  node scripts/license-admin.mjs keygen
  node scripts/license-admin.mjs public
  node scripts/license-admin.mjs issue --email x@y.com --tier pro [--expires YYYY-MM-DD] [--machine HASH]
  node scripts/license-admin.mjs list

Private key: ${privatePath}
Log: ${logPath}`);
}
