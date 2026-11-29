// Batch: import many video ideas at once, then let an overnight queue make them
// one after another without ever exceeding a cost cap. The cap is a hard stop:
// an item that would push the run over the cap is skipped, never started.
export type BatchItemStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped';

export interface BatchItem {
  id: string;
  title: string;
  /** Topic or full script, depending on the item's `kind`. */
  body: string;
  kind: 'topic' | 'script';
  minutes: number;
  tone: string;
  facts: 'facts' | 'fiction';
  format: 'story' | 'rhyme' | 'doodle' | 'trailer';
  status: BatchItemStatus;
  jobId: string | null;
  error: string | null;
  /** Actual spend recorded for this item, once it finished. */
  costUsd: number;
  createdAt: number;
  updatedAt: number;
}

export interface BatchImportIssue {
  /** 1-based row or item number in the imported file. */
  row: number;
  message: string;
}

export interface BatchImportResult {
  items: Omit<BatchItem, 'id' | 'status' | 'jobId' | 'error' | 'costUsd' | 'createdAt' | 'updatedAt'>[];
  issues: BatchImportIssue[];
  /** True when the input had more rows than the cap and was truncated. */
  truncated: boolean;
}

export const MAX_BATCH_ITEMS = 200;
export const MAX_BATCH_MINUTES = 60;
export const MIN_BATCH_MINUTES = 0.5;

export interface BatchRunSettings {
  /** Hard ceiling for the whole run, in USD. 0 means "no cap" is NOT allowed. */
  costCapUsd: number;
  /** Start no earlier than this clock time, e.g. "23:00". Empty = start now. */
  startAt: string;
  /** Stop starting new items after this time, e.g. "06:00". Empty = no limit. */
  stopAt: string;
  /** Stop the whole run when this many items have failed in a row. */
  maxConsecutiveFailures: number;
}

export interface BatchPlanEntry {
  itemId: string;
  title: string;
  /** Estimated cost of this item. */
  estimateUsd: number;
  /** Running total including this item. */
  cumulativeUsd: number;
  action: 'run' | 'skip';
  reason: string;
}

export interface BatchPlan {
  entries: BatchPlanEntry[];
  /** Items that will actually run. */
  runCount: number;
  skipCount: number;
  projectedUsd: number;
  capUsd: number;
  /** True when the cap stopped at least one item. */
  capReached: boolean;
  warnings: string[];
}

export interface BatchState {
  items: BatchItem[];
  settings: BatchRunSettings;
  /** Spend actually recorded for finished items in this run. */
  spentUsd: number;
  running: boolean;
  /** Epoch ms when the queue last advanced. */
  updatedAt: number;
}

export interface BatchApi {
  /** Parse pasted text, CSV or JSON into items. Never throws. */
  parse(input: { format: 'txt' | 'csv' | 'json'; text: string }): Promise<BatchImportResult>;
  /** Import parsed items into the queue (replaces the current list). */
  import(input: {
    format: 'txt' | 'csv' | 'json';
    text: string;
  }): Promise<{ ok: boolean; state?: BatchState; error?: string }>;
  state(): Promise<BatchState>;
  settings(patch: Partial<BatchRunSettings>): Promise<BatchState>;
  /** Estimate + decide what fits under the cap, without starting anything. */
  plan(): Promise<BatchPlan>;
  /** Start the queue; respects the cap, the window and the failure limit. */
  start(): Promise<{ ok: boolean; started: number; error?: string }>;
  stop(): Promise<{ ok: boolean }>;
  remove(itemId: string): Promise<BatchState>;
  clear(): Promise<BatchState>;
}

/** Defaults that make an overnight run safe rather than surprising. */
export const DEFAULT_BATCH_SETTINGS: BatchRunSettings = {
  costCapUsd: 5,
  startAt: '',
  stopAt: '',
  maxConsecutiveFailures: 3,
};
