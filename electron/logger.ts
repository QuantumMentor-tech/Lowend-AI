// JSONL logger with redaction. API keys must never reach this file.
import fs from 'node:fs';
import path from 'node:path';
import { redactSecrets } from '../src/core/logging/redact';

export type LogLevel = 'info' | 'warn' | 'error';

export class Logger {
  private readonly file: string;
  private extraSecrets: string[] = [];

  constructor(file: string) {
    this.file = file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  /** Register a literal secret that must be redacted even if it matches no pattern. */
  addSecret(secret: string): void {
    if (secret && secret.length >= 4) this.extraSecrets.push(secret);
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.write('info', message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.write('warn', message, meta);
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.write('error', message, meta);
  }

  private write(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    const line = JSON.stringify({
      at: new Date().toISOString(),
      level,
      message: redactSecrets(message, this.extraSecrets),
      meta: meta ? JSON.parse(redactSecrets(JSON.stringify(meta), this.extraSecrets)) : undefined,
    });
    try {
      fs.appendFileSync(this.file, line + '\n', 'utf8');
    } catch {
      /* logging must never crash the app */
    }
    if (level === 'error') console.error(redactSecrets(message, this.extraSecrets));
    else if (level === 'warn') console.warn(redactSecrets(message, this.extraSecrets));
    else console.info(redactSecrets(message, this.extraSecrets));
  }
}
