import { spawnSync } from 'node:child_process';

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
process.exit(check.status ?? 1);
