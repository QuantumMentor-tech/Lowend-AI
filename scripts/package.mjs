import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const allowUnsigned = process.env.LOWEND_ALLOW_UNSIGNED === '1';
const hasCertificate = Boolean(process.env.CSC_LINK || process.env.WIN_CSC_LINK);
if (!hasCertificate && !allowUnsigned) {
  console.error(
    'Refusing to build an unsigned Windows installer. Set CSC_LINK and CSC_KEY_PASSWORD, or use LOWEND_ALLOW_UNSIGNED=1 for a local test build.',
  );
  process.exit(1);
}

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const build = spawnSync(npm, ['run', 'build'], { stdio: 'inherit', shell: process.platform === 'win32' });
if (build.status !== 0) process.exit(build.status ?? 1);

const builder = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const builderArgs = ['electron-builder', '--win', '--x64', '--publish', 'never'];
if (allowUnsigned) {
  builderArgs.push('-c.win.signAndEditExecutable=false', '-c.win.verifyUpdateCodeSignature=false');
}
const pack = spawnSync(builder, builderArgs, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
if (pack.status !== 0) process.exit(pack.status ?? 1);

const node = process.execPath;
const check = spawnSync(node, ['scripts/check-fuses.mjs', 'release/win-unpacked/Lowend AI Video.exe'], {
  stdio: 'inherit',
  shell: false,
});
if (check.status !== 0) process.exit(check.status ?? 1);

if (!allowUnsigned) {
  const powershell = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const installerDir = 'release';
  const candidates = [
    path.join('release', 'win-unpacked', 'Lowend AI Video.exe'),
    ...fs
      .readdirSync(installerDir)
      .filter((name) => name.toLowerCase().endsWith('.exe'))
      .map((name) => path.join(installerDir, name)),
  ];
  for (const exe of candidates) {
    const signatureEnv = { ...process.env, LOWEND_SIGNED_EXE: path.resolve(exe) };
    delete signatureEnv.PSModulePath;
    const verify = spawnSync(
      powershell,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '$s = Get-AuthenticodeSignature -LiteralPath $env:LOWEND_SIGNED_EXE; if ($s.Status -ne "Valid") { Write-Error ("Signature status: " + $s.Status); exit 1 }',
      ],
      {
        stdio: 'inherit',
        shell: false,
        env: signatureEnv,
      },
    );
    if (verify.status !== 0) {
      console.error(`Refusing to release an unsigned or invalidly signed file: ${exe}`);
      process.exit(verify.status ?? 1);
    }
  }
}

// Write deterministic SHA256SUMS.txt for all release artifacts.
const releaseFiles = fs
  .readdirSync('release')
  .filter((name) => /\.(exe|blockmap|yml|json)$/i.test(name))
  .sort();
const checksumLines = releaseFiles.map((name) => {
  const full = path.join('release', name);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  return `${hash}  ${name}`;
});
if (checksumLines.length > 0) {
  fs.writeFileSync(path.join('release', 'SHA256SUMS.txt'), `${checksumLines.join('\n')}\n`, 'utf8');
}
process.exit(0);
