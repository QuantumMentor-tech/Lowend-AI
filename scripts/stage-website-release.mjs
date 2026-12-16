import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable version in package.json.');

const installerName = `Lowend AI Video-${version}-setup.exe`;
const installer = resolve(process.argv[2] ?? join(root, 'release', installerName));
if (basename(installer) !== installerName || !(await stat(installer)).isFile()) {
  throw new Error(`Expected the Windows installer for version ${version}.`);
}

const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const probe = `
  $ErrorActionPreference = 'Stop'
  $installer = Get-Item -LiteralPath $env:LOWEND_WEBSITE_INSTALLER
  $signature = Get-AuthenticodeSignature -LiteralPath $installer.FullName
  @{ name = $installer.VersionInfo.ProductName; version = $installer.VersionInfo.ProductVersion; status = [string]$signature.Status } | ConvertTo-Json -Compress
`;
const signatureEnv = { ...process.env, LOWEND_WEBSITE_INSTALLER: installer };
// Windows PowerShell needs its own module paths when launched from PowerShell 7.
delete signatureEnv.PSModulePath;
const metadata = JSON.parse(execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', probe], {
  encoding: 'utf8',
  env: signatureEnv,
}));
if (metadata.name !== 'Lowend AI Video' || metadata.version !== version) {
  throw new Error('The installer metadata does not match this release.');
}
if (metadata.status !== 'Valid') {
  throw new Error(`The public download requires a valid Authenticode signature. Found ${metadata.status}.`);
}

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

const website = join(root, 'website');
const fileName = `lowend-ai-video-${version}-setup.exe`;
const downloadDir = join(website, 'downloads');
const downloadFile = join(downloadDir, fileName);
const releaseConfig = join(website, 'js', 'release.js');
const token = randomUUID();
const temporaryInstaller = `${downloadFile}.${token}.tmp`;
const temporaryConfig = `${releaseConfig}.${token}.tmp`;
const sha256 = await checksum(installer);
const sizeMiB = Math.ceil((await stat(installer)).size / 1024 ** 2);
const config = {
  downloadUrl: `downloads/${fileName}`,
  version,
  description: `Windows x64 installer (${sizeMiB} MiB). SHA-256 ${sha256}`,
  sha256,
};

await mkdir(downloadDir, { recursive: true });
try {
  await copyFile(installer, temporaryInstaller);
  if (await checksum(temporaryInstaller) !== sha256) throw new Error('The staged installer failed its checksum check.');
  await writeFile(temporaryConfig, `window.lowendRelease = Object.freeze(${JSON.stringify(config, null, 2)});\n`);
  await rename(temporaryInstaller, downloadFile);
  await rename(temporaryConfig, releaseConfig);
} finally {
  await Promise.all([rm(temporaryInstaller, { force: true }), rm(temporaryConfig, { force: true })]);
}
console.info(`Staged ${downloadFile} and connected the website download button.`);
