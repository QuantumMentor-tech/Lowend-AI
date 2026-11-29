// Batch import parsing. Three input shapes, one output: a list of items plus the
// rows that could not be read. Never throws: a broken row is reported, not fatal.
import type { BatchImportIssue, BatchImportResult, BatchItem } from '../../shared/batch';
import { MAX_BATCH_ITEMS, MAX_BATCH_MINUTES, MIN_BATCH_MINUTES } from '../../shared/batch';

type Draft = Omit<BatchItem, 'id' | 'status' | 'jobId' | 'error' | 'costUsd' | 'createdAt' | 'updatedAt'>;

const FORMATS = ['story', 'rhyme', 'doodle', 'trailer'] as const;

function clampMinutes(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 5;
  return Math.min(MAX_BATCH_MINUTES, Math.max(MIN_BATCH_MINUTES, n));
}

function asFormat(value: unknown): Draft['format'] {
  const text = String(value ?? '')
    .trim()
    .toLowerCase();
  return (FORMATS as readonly string[]).includes(text) ? (text as Draft['format']) : 'story';
}

function asFacts(value: unknown): 'facts' | 'fiction' {
  return String(value ?? '')
    .trim()
    .toLowerCase() === 'fiction'
    ? 'fiction'
    : 'facts';
}

function draft(partial: Partial<Draft>): Draft {
  const body = String(partial.body ?? '').trim();
  const title = String(partial.title ?? '').trim() || body.split(/\r\n|\r|\n/)[0].slice(0, 80) || 'Untitled';
  return {
    title,
    body,
    kind: partial.kind === 'script' ? 'script' : 'topic',
    minutes: clampMinutes(partial.minutes),
    tone: String(partial.tone ?? 'warm').trim() || 'warm',
    facts: partial.facts ?? 'facts',
    format: partial.format ?? 'story',
  };
}

/**
 * Split one CSV line, honouring quoted fields and doubled quotes. Enough for the
 * exports people actually paste from a spreadsheet.
 */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === ',' || ch === ';' || ch === '\t') {
      out.push(field.trim());
      field = '';
      continue;
    }
    field += ch;
  }
  out.push(field.trim());
  return out;
}

const HEADER_ALIASES: Record<string, keyof Draft> = {
  title: 'title',
  name: 'title',
  topic: 'body',
  idea: 'body',
  prompt: 'body',
  body: 'body',
  script: 'body',
  minutes: 'minutes',
  length: 'minutes',
  duration: 'minutes',
  tone: 'tone',
  style: 'tone',
  facts: 'facts',
  fact: 'facts',
  fiction: 'facts',
  format: 'format',
  kind: 'format',
  type: 'format',
};

function parseCsv(text: string, issues: BatchImportIssue[]): Draft[] {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.trim());
  if (lines.length === 0) return [];

  const headerCells = splitCsvLine(lines[0]).map((cell) => cell.trim().toLowerCase());
  const mapped = headerCells.map((cell) => HEADER_ALIASES[cell] ?? null);
  const hasHeader = mapped.some((value) => value !== null);
  const body = hasHeader ? lines.slice(1) : lines;

  const drafts: Draft[] = [];
  body.forEach((line, i) => {
    const cells = splitCsvLine(line);
    if (cells.every((cell) => !cell)) return;
    const row = i + (hasHeader ? 2 : 1);
    if (!hasHeader) {
      if (!cells[0]) {
        issues.push({ row, message: 'The row has no title.' });
        return;
      }
      drafts.push(draft({ title: cells[0], body: cells[0] }));
      return;
    }
    const record: Partial<Draft> = {};
    mapped.forEach((field, index) => {
      if (!field) return;
      const value = cells[index];
      if (value === undefined) return;
      if (field === 'minutes') record.minutes = clampMinutes(value);
      else if (field === 'facts') record.facts = asFacts(value);
      else if (field === 'format') record.format = asFormat(value);
      else if (field === 'kind') record.kind = value.toLowerCase() === 'script' ? 'script' : 'topic';
      else (record as Record<string, unknown>)[field] = value;
    });
    if (!record.body && !record.title) {
      issues.push({ row, message: 'The row has neither a topic nor a title.' });
      return;
    }
    drafts.push(draft(record));
  });
  return drafts;
}

function parseJson(text: string, issues: BatchImportIssue[]): Draft[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    issues.push({ row: 1, message: 'Not valid JSON: ' + (err instanceof Error ? err.message : String(err)) });
    return [];
  }
  const list = Array.isArray(value) ? value : (value as { items?: unknown })?.items;
  if (!Array.isArray(list)) {
    issues.push({ row: 1, message: 'Expected a list of items, or an object with an "items" list.' });
    return [];
  }
  const drafts: Draft[] = [];
  list.forEach((entry, i) => {
    const row = i + 1;
    if (typeof entry === 'string') {
      drafts.push(draft({ body: entry, title: entry }));
      return;
    }
    if (!entry || typeof entry !== 'object') {
      issues.push({ row, message: 'The item is not an object.' });
      return;
    }
    const record = entry as Record<string, unknown>;
    const body = String(record.topic ?? record.body ?? record.script ?? record.idea ?? '').trim();
    if (!body) {
      issues.push({ row, message: 'The item has no topic, body or script.' });
      return;
    }
    drafts.push(
      draft({
        title: String(record.title ?? record.name ?? ''),
        body,
        kind: record.kind === 'script' || record.script ? 'script' : 'topic',
        minutes: clampMinutes(record.minutes),
        tone: String(record.tone ?? 'warm'),
        facts: asFacts(record.facts),
        format: asFormat(record.format ?? record.kind),
      }),
    );
  });
  return drafts;
}

function parseTxt(text: string): Draft[] {
  // One idea per line; a line of only "---" separates long-form scripts.
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^-{3,}$/.test(line))
    .map((line) => draft({ title: line.slice(0, 80), body: line }));
}

/** Parse an import file into items. Caps the list at MAX_BATCH_ITEMS. */
export function parseBatchImport(input: { format: 'txt' | 'csv' | 'json'; text: string }): BatchImportResult {
  const issues: BatchImportIssue[] = [];
  const text = String(input.text ?? '');
  if (!text.trim())
    return { items: [], issues: [{ row: 0, message: 'There is nothing to import.' }], truncated: false };

  let drafts: Draft[];
  if (input.format === 'csv') drafts = parseCsv(text, issues);
  else if (input.format === 'json') drafts = parseJson(text, issues);
  else drafts = parseTxt(text);

  const truncated = drafts.length > MAX_BATCH_ITEMS;
  if (truncated) {
    issues.push({
      row: MAX_BATCH_ITEMS + 1,
      message: 'Only the first ' + MAX_BATCH_ITEMS + ' items were imported.',
    });
  }
  const items = drafts.slice(0, MAX_BATCH_ITEMS).filter((entry) => entry.body.length > 0);
  if (items.length === 0 && issues.length === 0) issues.push({ row: 0, message: 'No usable items were found.' });
  return { items, issues, truncated };
}
