export interface ContentGuardWarning {
  category: 'real_person' | 'copyrighted_character';
  match: string;
  message: string;
}

export interface ContentGuardResult {
  flagged: boolean;
  warnings: ContentGuardWarning[];
}

const REAL_PERSON_PATTERNS: readonly RegExp[] = [
  /\b(elon musk|taylor swift|donald trump|joe biden|barack obama|keanu reeves|scarlett johansson|tom cruise|beyonce|rihanna|cristiano ronaldo|lionel messi|mrbeast)\b/i,
];

const COPYRIGHT_CHARACTER_PATTERNS: readonly RegExp[] = [
  /\b(mickey mouse|minnie mouse|donald duck|spider-?man|iron man|captain america|batman|superman|wonder woman|harry potter|hermione|darth vader|luke skywalker|yoda|pikachu|charizard|super mario|luigi|zelda|link|sonic the hedgehog|naruto|goku|vegeta|luffy|elsa|anna|shrek|spongebob|bart simpson|homer simpson)\b/i,
];

/**
 * Warn when a prompt names real people or well-known copyrighted characters.
 */
export function checkPromptContentGuard(prompt: string): ContentGuardResult {
  const text = String(prompt ?? '');
  const warnings: ContentGuardWarning[] = [];
  const seen = new Set<string>();

  for (const re of REAL_PERSON_PATTERNS) {
    const m = re.exec(text);
    if (m && !seen.has(m[0].toLowerCase())) {
      seen.add(m[0].toLowerCase());
      warnings.push({
        category: 'real_person',
        match: m[0],
        message: `"${m[0]}" appears to name a real person. Ensure you have likeness rights or use a fictional character instead.`,
      });
    }
  }

  for (const re of COPYRIGHT_CHARACTER_PATTERNS) {
    const m = re.exec(text);
    if (m && !seen.has(m[0].toLowerCase())) {
      seen.add(m[0].toLowerCase());
      warnings.push({
        category: 'copyrighted_character',
        match: m[0],
        message: `"${m[0]}" appears to be a copyrighted/trademarked character. Providers may reject this prompt; use an original character.`,
      });
    }
  }

  return {
    flagged: warnings.length > 0,
    warnings,
  };
}

/**
 * Translate raw provider policy/safety/copyright errors into plain language.
 */
export function translateProviderPolicyError(rawMessage: string, provider?: string): string {
  const msg = String(rawMessage ?? '');
  const who = provider ? `${provider}` : 'The provider';

  if (/content_policy|safety|moderation|nsfw|sexual|violence|hate|self[-_ ]harm/i.test(msg)) {
    return `${who} blocked this request under its content safety policy. Rephrase the prompt to remove sensitive, violent, or restricted terms and try again.`;
  }
  if (/copyright|trademark|intellectual property|ip_violation|celebrity|likeness/i.test(msg)) {
    return `${who} rejected this prompt because it references a protected character, trademark, or real person's likeness. Replace it with an original description.`;
  }
  if (/quota|billing|insufficient_quota|credit/i.test(msg)) {
    return `${who} declined the request due to account billing or quota limits. Check your provider account balance.`;
  }
  return msg;
}
