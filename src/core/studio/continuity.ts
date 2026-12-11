// Continuity ledger: a token-budgeted context builder and a deterministic
// contradiction checker. Only approved summaries enter the context, so a draft
// ledger write cannot steer later generation until the user approves it.
import type {
  ContinuityContext,
  ContinuityIssue,
  StudioBible,
  StudioSummary,
} from '../../shared/studio';

export function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil(String(text ?? '').length / 4));
}

function clipToTokens(text: string, tokens: number): { text: string; truncated: boolean } {
  const limit = Math.max(0, Math.floor(tokens)) * 4;
  if (text.length <= limit) return { text, truncated: false };
  return { text: text.slice(0, Math.max(0, limit - 1)).trimEnd() + '…', truncated: true };
}

export function summaryText(summary: StudioSummary): string {
  const lines = [`S${summary.season} E${summary.episode}`];
  if (summary.events.length) lines.push('Events: ' + summary.events.join('; '));
  if (summary.characterStates.length) {
    lines.push('Character states: ' + summary.characterStates.map((s) => `${s.character}: ${s.state}`).join('; '));
  }
  if (summary.relationshipChanges.length) {
    lines.push('Relationships: ' + summary.relationshipChanges.map((r) => `${r.pair}: ${r.change}`).join('; '));
  }
  if (summary.openThreads.length) lines.push('Open threads: ' + summary.openThreads.join('; '));
  return lines.join('\n');
}

function byPosition(a: StudioSummary, b: StudioSummary): number {
  return a.season - b.season || a.episode - b.episode;
}

function words(text: string): Set<string> {
  return new Set(
    String(text ?? '')
      .toLowerCase()
      .split(/[^a-z0-9']+/i)
      .filter((word) => word.length >= 4),
  );
}

/**
 * Bible, then the newest approved summaries that fit, then older summaries whose
 * text overlaps the query. The budget is a soft target: section headers can push
 * the final count slightly over, which is reported.
 */
export function buildContinuityContext(input: {
  bible: StudioBible;
  summaries: StudioSummary[];
  budgetTokens: number;
  query?: string;
}): ContinuityContext {
  const budget = Math.max(32, Math.floor(Number(input.budgetTokens) || 800));
  const approved = input.summaries.filter((summary) => summary.approved).sort(byPosition);
  const pieces: string[] = [];
  let used = 0;
  let truncated = false;

  const bibleTokens = Math.floor(budget * 0.35);
  const bible = input.bible.approved
    ? clipToTokens(input.bible.text ?? '', bibleTokens)
    : { text: '', truncated: false };
  if (bible.text.trim()) {
    pieces.push('STORY BIBLE\n' + bible.text.trim());
    used += estimateTokens(bible.text);
  }
  if (bible.truncated) truncated = true;

  const included = new Set<string>();
  const chronological = [...approved].reverse();
  for (const summary of chronological) {
    const text = summaryText(summary);
    const cost = estimateTokens(text);
    if (used + cost > budget) {
      truncated = true;
      continue;
    }
    pieces.push(text);
    included.add(summary.id);
    used += cost;
  }

  const queryWords = words(input.query ?? '');
  if (queryWords.size > 0) {
    const older = approved
      .filter((summary) => !included.has(summary.id))
      .map((summary) => ({ summary, overlap: [...words(summaryText(summary))].filter((word) => queryWords.has(word)).length }))
      .filter((entry) => entry.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap || byPosition(a.summary, b.summary));
    for (const entry of older) {
      const text = summaryText(entry.summary);
      const cost = estimateTokens(text);
      if (used + cost > budget) {
        truncated = true;
        break;
      }
      pieces.push(text);
      included.add(entry.summary.id);
      used += cost;
    }
  }

  const text = pieces.join('\n\n');
  return {
    text,
    tokens: estimateTokens(text),
    summaryIds: [...included],
    bibleIncluded: Boolean(bible.text.trim()),
    truncated,
  };
}

function norm(value: string): string {
  return String(value ?? '').trim().toLowerCase();
}

function mentions(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

/** Deterministic checks over the approved ledger. */
export function checkContinuity(input: {
  summaries: StudioSummary[];
  sceneIdxs: number[];
  onlyApproved?: boolean;
}): ContinuityIssue[] {
  const summaries = input.summaries
    .filter((summary) => (input.onlyApproved === false ? true : summary.approved))
    .sort(byPosition);
  const issues: ContinuityIssue[] = [];

  // Same episode written twice.
  const seen = new Map<string, string[]>();
  for (const summary of summaries) {
    const key = `${summary.season}:${summary.episode}`;
    seen.set(key, [...(seen.get(key) ?? []), summary.id]);
  }
  for (const [key, ids] of seen) {
    if (ids.length > 1) {
      issues.push({
        code: 'duplicate-episode',
        severity: 'error',
        message: `Episode ${key.replace(':', ' E')} has ${ids.length} summaries. Keep one per episode.`,
        summaryIds: ids,
      });
    }
  }

  // Dead vs alive across the ledger.
  const states = new Map<string, { dead: string[]; alive: string[]; label: string }>();
  for (const summary of summaries) {
    for (const entry of summary.characterStates) {
      const key = norm(entry.character);
      if (!key) continue;
      const slot = states.get(key) ?? { dead: [], alive: [], label: entry.character };
      if (mentions(entry.state, /\b(dead|dies|died|killed|deceased)\b/i)) slot.dead.push(summary.id);
      if (mentions(entry.state, /\b(alive|living|survives|survived)\b/i)) slot.alive.push(summary.id);
      states.set(key, slot);
    }
  }
  for (const slot of states.values()) {
    if (slot.dead.length && slot.alive.length) {
      issues.push({
        code: 'dead-alive',
        severity: 'error',
        message: `${slot.label} is recorded as both dead and alive.`,
        summaryIds: [...new Set([...slot.dead, ...slot.alive])],
      });
    }
  }

  // Relationship flips without an explicit change marker.
  const relations = new Map<string, { friendly: string[]; hostile: string[]; label: string }>();
  for (const summary of summaries) {
    for (const change of summary.relationshipChanges) {
      const pair = String(change.pair ?? '').trim();
      if (!pair) continue;
      const key = pair.toLowerCase().split(/\s*(?:&|and|\/|—|-)\s*/).filter(Boolean).sort().join('|');
      const slot = relations.get(key) ?? { friendly: [], hostile: [], label: pair };
      if (mentions(change.change, /\b(friend|friends|ally|allies|love|lovers|trust)\b/i)) slot.friendly.push(summary.id);
      if (mentions(change.change, /\b(enemy|enemies|rival|rivals|betray|hate|hostile)\b/i)) slot.hostile.push(summary.id);
      relations.set(key, slot);
    }
  }
  for (const slot of relations.values()) {
    if (slot.friendly.length && slot.hostile.length && slot.friendly[0] !== slot.hostile[0]) {
      issues.push({
        code: 'relationship',
        severity: 'warning',
        message: `${slot.label} flips between friendly and hostile without a clear break.`,
        summaryIds: [...new Set([...slot.friendly, ...slot.hostile])],
      });
    }
  }

  // Scene citations that do not exist in the storyboard.
  const known = new Set(input.sceneIdxs);
  for (const summary of summaries) {
    for (const sceneIdx of summary.sceneCitations) {
      if (!known.has(sceneIdx + 1) && !known.has(sceneIdx)) {
        issues.push({
          code: 'missing-scene',
          severity: 'warning',
          message: `S${summary.season} E${summary.episode} cites scene ${sceneIdx}, which is not on the storyboard.`,
          summaryIds: [summary.id],
          sceneIdx,
        });
      }
    }
  }

  return issues;
}
