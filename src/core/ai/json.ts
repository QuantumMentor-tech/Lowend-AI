// Lenient parsing for LLM answers: models wrap JSON in fences or add prose.
const TICK = String.fromCharCode(96);
const FENCE = new RegExp(TICK + '{3}(?:json)?\\s*([\\s\\S]*?)' + TICK + '{3}', 'i');

/** Pull the first balanced JSON object out of an LLM answer. */
export function extractJsonObject(text: string): unknown {
  const raw = String(text ?? '').trim();
  const fenced = FENCE.exec(raw);
  const source = fenced && fenced[1] ? fenced[1] : raw;

  const start = source.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/** Strip code fences and stray preamble from a plain-text LLM answer. */
export function stripFences(text: string): string {
  const raw = String(text ?? '').trim();
  const fenced = FENCE.exec(raw);
  return (fenced && fenced[1] ? fenced[1] : raw).trim();
}
