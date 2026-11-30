import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/** Extract downloaded archives. ZIP uses PowerShell on Windows; 7z needs an installed 7-Zip. */
export async function extractArchive(archive: string, destination: string): Promise<{ ok: boolean; error?: string }> {
  if (!fs.existsSync(archive)) return { ok: false, error: `Archive not found: ${archive}` };
  fs.mkdirSync(destination, { recursive: true });
  if (/\.zip$/i.test(archive)) {
    try {
      await exec('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath '${archive.replace(/'/g, "''")}' -DestinationPath '${destination.replace(/'/g, "''")}' -Force`,
      ]);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
  if (/\.7z$/i.test(archive)) {
    try {
      await exec('7z', ['x', archive, `-o${destination}`, '-y']);
      return { ok: true };
    } catch {
      return { ok: false, error: '7-Zip was not found. Install 7-Zip (or point the app to 7z.exe) to unpack this model.' };
    }
  }
  return { ok: false, error: `Unsupported archive format: ${path.extname(archive)}` };
}
