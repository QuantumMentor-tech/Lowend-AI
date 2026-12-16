import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { isAbsoluteExecutable, type ProcessSupervisor } from '../process/supervisor';

interface ExtractOptions {
  supervisor?: ProcessSupervisor;
  logDir?: string;
  /** Bundled 7za.exe; avoids requiring a system 7-Zip install. */
  sevenZipPath?: string;
}

function windowsPowerShell(): string | null {
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  const candidate = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return fs.existsSync(candidate) ? candidate : null;
}

function sevenZip(bundled?: string): string | null {
  const candidates = [
    bundled,
    process.env.LOWEND_7Z,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, '7-Zip', '7z.exe') : null,
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], '7-Zip', '7z.exe') : null,
  ].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function run(
  supervisor: ProcessSupervisor | undefined,
  id: string,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  logDir?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  if (!supervisor) {
    return Promise.reject(new Error('Archive extraction needs the process supervisor.'));
  }
  if (!isAbsoluteExecutable(command)) {
    return Promise.reject(new Error(`Refusing to run the extractor: executable path must be absolute (${command}).`));
  }
  if (!fs.existsSync(command)) {
    return Promise.reject(new Error(`Extractor was not found at ${command}.`));
  }
  return new Promise((resolve, reject) => {
    try {
      supervisor.start({
        id,
        kind: 'other',
        label: 'Archive extraction',
        transient: true,
        logName: 'extract',
        command,
        args,
        env,
        logDir,
        onChild(child: ChildProcess) {
          let stdout = '';
          let stderr = '';
          child.stdout?.setEncoding('utf8');
          child.stderr?.setEncoding('utf8');
          child.stdout?.on('data', (chunk: string) => {
            stdout = (stdout + chunk).slice(-256 * 1024);
          });
          child.stderr?.on('data', (chunk: string) => {
            stderr = (stderr + chunk).slice(-256 * 1024);
          });
          child.once('error', reject);
          child.once('close', (code) => resolve({ code: code ?? 0, stdout, stderr }));
        },
      });
    } catch (error) {
      reject(error);
    }
  });
}

/** Extract downloaded archives. ZIP uses the Windows system tar or PowerShell; 7z needs an absolute executable. */
export async function extractArchive(
  archive: string,
  destination: string,
  options: ExtractOptions = {},
): Promise<{ ok: boolean; error?: string }> {
  if (!fs.existsSync(archive)) return { ok: false, error: `Archive not found: ${archive}` };
  fs.mkdirSync(destination, { recursive: true });
  const id = `extract-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (/\.zip$/i.test(archive)) {
    try {
      if (process.platform === 'win32') {
        const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
        if (fs.existsSync(tar)) {
          const result = await run(options.supervisor, id, tar, ['-xf', archive, '-C', destination], {}, options.logDir);
          return result.code === 0
            ? { ok: true }
            : { ok: false, error: result.stderr.trim() || `tar exited with code ${result.code}.` };
        }
        const powershell = windowsPowerShell();
        if (!powershell) return { ok: false, error: 'PowerShell was not found, so the ZIP cannot be unpacked.' };
        const script =
          'Expand-Archive -LiteralPath $env:LOWEND_ARCHIVE -DestinationPath $env:LOWEND_DEST -Force -ErrorAction Stop';
        const result = await run(
          options.supervisor,
          id,
          powershell,
          ['-NoProfile', '-NonInteractive', '-Command', script],
          { LOWEND_ARCHIVE: archive, LOWEND_DEST: destination },
          options.logDir,
        );
        if (result.code !== 0) {
          return { ok: false, error: result.stderr.trim() || `PowerShell exited with code ${result.code}.` };
        }
        return { ok: true };
      }
      const unzip = ['/usr/bin/unzip', '/bin/unzip'].find((candidate) => fs.existsSync(candidate));
      if (!unzip) return { ok: false, error: 'unzip was not found, so the ZIP cannot be unpacked.' };
      const result = await run(options.supervisor, id, unzip, ['-o', archive, '-d', destination], {}, options.logDir);
      return result.code === 0
        ? { ok: true }
        : { ok: false, error: result.stderr.trim() || `unzip exited with code ${result.code}.` };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  if (/\.7z$/i.test(archive)) {
    const sz = sevenZip(options.sevenZipPath);
    if (!sz) {
      return { ok: false, error: '7-Zip was not found. Install 7-Zip or set LOWEND_7Z to the full path of 7z.exe.' };
    }
    try {
      const result = await run(options.supervisor, id, sz, ['x', archive, `-o${destination}`, '-y'], {}, options.logDir);
      if (result.code !== 0) {
        return { ok: false, error: result.stderr.trim() || `7-Zip exited with code ${result.code}.` };
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  return { ok: false, error: `Unsupported archive format: ${path.extname(archive)}` };
}
