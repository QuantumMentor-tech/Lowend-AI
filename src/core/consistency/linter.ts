import type {
  ConsistencyEntity,
  TagLintMatch,
  TagLintReport,
} from '../../shared/libraries';

const TAG_REGEX = /@([a-zA-Z0-9][a-zA-Z0-9_-]{0,63})/g;

/** Normalize any raw handle into canonical `@lowercase_slug` form. */
export function normalizeTagHandle(raw: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned ? `@${cleaned.slice(0, 64)}` : '@untitled';
}

/** Normalize an alias list, deduplicating and excluding the canonical tag. */
export function normalizeAliases(aliases: readonly string[], canonicalTag: string): string[] {
  const seen = new Set<string>([canonicalTag.toLowerCase()]);
  const out: string[] = [];
  for (const raw of aliases) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    const normalized = normalizeTagHandle(trimmed);
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

export interface ExtractedTag {
  rawTag: string;
  normalized: string;
  start: number;
  end: number;
}

/** Extract all `@tag` occurrences from a prompt string with their character offsets. */
export function extractTagsFromPrompt(prompt: string): ExtractedTag[] {
  const text = String(prompt ?? '');
  const out: ExtractedTag[] = [];
  TAG_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TAG_REGEX.exec(text)) !== null) {
    const rawTag = match[0];
    out.push({
      rawTag,
      normalized: `@${match[1].toLowerCase()}`,
      start: match.index,
      end: match.index + rawTag.length,
    });
  }
  return out;
}

/**
 * Lint `@tag` references in any prompt against the active Consistency Library
 * entities (project-scoped entities take precedence over global entities when
 * both exist, unless two distinct entities in the same effective scope match).
 */
export function lintPromptTags(
  prompt: string,
  entities: readonly ConsistencyEntity[],
  projectId?: string | null,
  declarations: readonly { name: string; type: 'character' | 'place' }[] = [],
): TagLintReport {
  const extracted = extractTagsFromPrompt(prompt);
  if (extracted.length === 0) {
    return { matches: [], unknownTags: [], aliasTags: [], ambiguousTags: [], ok: true };
  }

  // Filter entities visible to this context: global + matching projectId (if given).
  const visible = entities.filter(
    (e) => e.scope === 'global' || (Boolean(projectId) && e.projectId === projectId),
  );

  // Prefer project scope over global if a project entity was copied from global.
  type TagEntity = Pick<ConsistencyEntity, 'id' | 'tag' | 'name' | 'aliases' | 'scope' | 'type'>;
  const local: TagEntity[] = declarations
    .filter((decl) => decl && (decl.type === 'character' || decl.type === 'place') && typeof decl.name === 'string' && decl.name.trim())
    .filter((decl) => !visible.some((entity) => entity.scope === 'project' && entity.type === decl.type &&
      entity.tag === normalizeTagHandle(decl.name) && entity.name.toLowerCase() === decl.name.toLowerCase()))
    .map((decl, index) => ({ id: `declaration-${index}`, tag: normalizeTagHandle(decl.name),
      name: decl.name, type: decl.type, aliases: [], scope: 'project' }));
  const byTag = new Map<string, { entity: TagEntity; viaAlias: boolean }[]>();
  for (const entity of [...visible, ...local]) {
    const canonical = entity.tag.toLowerCase();
    const list = byTag.get(canonical) ?? [];
    list.push({ entity, viaAlias: false });
    byTag.set(canonical, list);

    for (const alias of entity.aliases) {
      const aliasKey = alias.toLowerCase();
      const aliasList = byTag.get(aliasKey) ?? [];
      aliasList.push({ entity, viaAlias: true });
      byTag.set(aliasKey, aliasList);
    }
  }

  const matches: TagLintMatch[] = [];
  const unknownTags: string[] = [];
  const aliasTags: { rawTag: string; canonicalTag: string }[] = [];
  const ambiguousTags: string[] = [];

  for (const item of extracted) {
    const candidates = byTag.get(item.normalized) ?? [];
    if (candidates.length === 0) {
      matches.push({
        rawTag: item.rawTag,
        start: item.start,
        end: item.end,
        status: 'unknown',
        suggestion: 'Create this @tag in Consistency Library or fix spelling.',
      });
      if (!unknownTags.includes(item.rawTag)) unknownTags.push(item.rawTag);
      continue;
    }

    // If both project and global match, project wins unless multiple project entities collide.
    const projectCandidates = candidates.filter((c) => c.entity.scope === 'project');
    const effective = projectCandidates.length > 0 ? projectCandidates : candidates;

    // Deduplicate by entity id
    const uniqueById = new Map<string, { entity: TagEntity; viaAlias: boolean }>();
    for (const c of effective) {
      if (!uniqueById.has(c.entity.id)) uniqueById.set(c.entity.id, c);
    }

    if (uniqueById.size > 1) {
      matches.push({
        rawTag: item.rawTag,
        start: item.start,
        end: item.end,
        status: 'ambiguous',
        suggestion: 'Multiple entities match this @tag; rename one in Consistency Library.',
      });
      if (!ambiguousTags.includes(item.rawTag)) ambiguousTags.push(item.rawTag);
      continue;
    }

    const picked = Array.from(uniqueById.values())[0]!;
    if (picked.viaAlias) {
      matches.push({
        rawTag: item.rawTag,
        start: item.start,
        end: item.end,
        status: 'alias',
        entityId: picked.entity.id,
        entityName: picked.entity.name,
        entityType: picked.entity.type,
        canonicalTag: picked.entity.tag,
        suggestion: `Renamed to ${picked.entity.tag}`,
      });
      aliasTags.push({ rawTag: item.rawTag, canonicalTag: picked.entity.tag });
    } else {
      matches.push({
        rawTag: item.rawTag,
        start: item.start,
        end: item.end,
        status: 'resolved',
        entityId: picked.entity.id,
        entityName: picked.entity.name,
        entityType: picked.entity.type,
        canonicalTag: picked.entity.tag,
      });
    }
  }

  return {
    matches,
    unknownTags,
    aliasTags,
    ambiguousTags,
    ok: unknownTags.length === 0 && ambiguousTags.length === 0,
  };
}

/** Replace all occurrences of `fromTag` (case-insensitive) with `toTag` in a prompt. */
export function rewriteTagInPrompt(prompt: string, fromTag: string, toTag: string): string {
  const fromNorm = normalizeTagHandle(fromTag).slice(1);
  const toNorm = normalizeTagHandle(toTag);
  const re = new RegExp(`@${fromNorm}(?![a-zA-Z0-9_-])`, 'gi');
  return String(prompt ?? '').replace(re, toNorm);
}
