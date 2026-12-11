import fs from 'node:fs';
import path from 'node:path';
import type { UsageCounters, UsageEventInput } from '../../shared/beta';

export function emptyUsageCounters(optIn = false): UsageCounters {
  return {
    optIn,
    buildsStarted: 0,
    buildsFinished: 0,
    failuresByCategory: {},
    lastUpdatedAt: null,
  };
}

/**
 * Local store for opt-in anonymous usage counters.
 * Records only build counts and failure categories — never prompts, titles, or content.
 */
export class UsageCounterStore {
  private readonly filePath: string;
  private isOptIn: () => boolean;

  constructor(filePath: string, isOptIn: () => boolean) {
    this.filePath = filePath;
    this.isOptIn = isOptIn;
  }

  snapshot(): UsageCounters {
    const optIn = this.isOptIn();
    try {
      if (!fs.existsSync(this.filePath)) return emptyUsageCounters(optIn);
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<UsageCounters>;
      return {
        optIn,
        buildsStarted: Number(parsed.buildsStarted ?? 0),
        buildsFinished: Number(parsed.buildsFinished ?? 0),
        failuresByCategory:
          parsed.failuresByCategory && typeof parsed.failuresByCategory === 'object'
            ? { ...parsed.failuresByCategory }
            : {},
        lastUpdatedAt: typeof parsed.lastUpdatedAt === 'number' ? parsed.lastUpdatedAt : null,
      };
    } catch {
      return emptyUsageCounters(optIn);
    }
  }

  record(input: UsageEventInput): UsageCounters {
    const cur = this.snapshot();
    if (!cur.optIn) return cur;
    if (input.event === 'build_started') {
      cur.buildsStarted += 1;
    } else if (input.event === 'build_finished') {
      cur.buildsFinished += 1;
    } else if (input.event === 'build_failed') {
      const cat = (input.category ?? 'unknown').trim().toLowerCase().slice(0, 40) || 'unknown';
      cur.failuresByCategory[cat] = (cur.failuresByCategory[cat] ?? 0) + 1;
    }
    cur.lastUpdatedAt = Date.now();
    this.write(cur);
    return cur;
  }

  reset(): UsageCounters {
    const next = emptyUsageCounters(this.isOptIn());
    this.write(next);
    return next;
  }

  private write(data: UsageCounters): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(data, null, 2), 'utf8');
  }
}
