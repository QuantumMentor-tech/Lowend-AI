// Chapter mood + SFX detection from the script text. Pure functions: the same
// rules decide the automatic pick in the UI preview and in the render job, so a
// plan shown to the user is exactly the plan that gets built.
import type { MusicMood, MusicSceneInput, SfxPlacement } from '../../shared/music';

interface MoodRule {
  mood: MusicMood;
  pattern: RegExp;
  weight: number;
}

/**
 * Mood keywords, strongest first. A rule scores every hit, so a chapter that
 * says "quiet, gentle, sleepy" outranks one stray mention of "storm".
 */
const MOOD_RULES: MoodRule[] = [
  {
    mood: 'horror',
    weight: 3,
    pattern:
      /\b(horror|terrifying|terror|scream|screamed|blood|corpse|ghost|haunted|monster|demon|curse|dread|eerie|sinister|creak|groan|whisper(s|ed)? in the dark|darkness|shadow(s)? moved|fear|afraid|panic)\b/gi,
  },
  {
    mood: 'kids',
    weight: 2,
    pattern:
      /\b(kid(s)?|child(ren)?|little one|mommy|mummy|daddy|puppy|kitten|teddy|toy(s)?|playground|giggle(s|d)?|giggling|silly|nap time|bedtime story|fairy|unicorn|dragon|rainbow|candy|snack)\b/gi,
  },
  {
    mood: 'epic',
    weight: 2,
    pattern:
      /\b(epic|battle|army|kingdom|throne|hero(es)?|quest|journey|mountain(s)?|storm(s)?|thunder|lightning|victory|triumph|legend|destiny|crown|war|clash|rise|rising|conquer)\b/gi,
  },
  {
    mood: 'fun',
    weight: 2,
    pattern:
      /\b(fun|funny|silly|joke|laughed|laughing|laughter|party|dance(d|s)?|dancing|music played|celebrat(e|ed|ion)|cheer(ed|s)?|bounce(d|s)?|playful|mischief|trick)\b/gi,
  },
  {
    mood: 'story',
    weight: 1,
    pattern:
      /\b(once upon a time|long ago|the story|remember(ed)?|grandmother|grandfather|village|harbor|harbour|lighthouse|letter|photograph|memory|years later|that night|the next morning)\b/gi,
  },
  {
    mood: 'calm',
    weight: 1,
    pattern:
      /\b(calm|quiet|still|gentle|soft|slow|sleep(y|ing)?|morning|sunrise|sunset|breeze|ocean|waves|rain fell softly|peaceful|rest(ed)?|breathe(d)?|warm|cozy|field(s)?)\b/gi,
  },
  {
    mood: 'sad',
    weight: 2,
    pattern:
      /\b(grief|grieving|loss|lost|alone|lonely|tears?|cried|crying|funeral|goodbye|miss(ed)?|heartbroken|sorrow|regret|empty|farewell)\b/gi,
  },
  {
    mood: 'mysterious',
    weight: 2,
    pattern:
      /\b(secret|clue|hidden|unknown|strange|puzzle|riddle|shadowy|whisper(ed|s)?|cipher|enigma|unexplained|vanished|disappeared|conspiracy)\b/gi,
  },
];

function countMatches(text: string, pattern: RegExp): number {
  // A global regex carries lastIndex between calls; reset it every time.
  pattern.lastIndex = 0;
  let count = 0;
  while (pattern.exec(text) !== null) {
    count += 1;
    if (count > 50) break;
  }
  return count;
}

/** All moods that appear in a piece of text, with their scores. */
export function moodScores(text: string): { mood: MusicMood; score: number }[] {
  const value = String(text ?? '');
  return MOOD_RULES.map((rule) => ({ mood: rule.mood, score: countMatches(value, rule.pattern) * rule.weight })).sort(
    (a, b) => b.score - a.score,
  );
}

/** Chapter mood from its text; `fallback` when nothing matched ("story"). */
export function detectMood(text: string, fallback: MusicMood = 'story'): MusicMood {
  const scored = moodScores(text);
  const best = scored[0];
  return best && best.score > 0 ? best.mood : fallback;
}

interface SfxRule {
  /** Tag matched against the library, also used as the display title. */
  tag: string;
  pattern: RegExp;
}

/**
 * Scene text → sound effect. Ordered most specific first, because "the door
 * creaked open" should be a door, not a generic "open" hit.
 */
const SFX_RULES: SfxRule[] = [
  { tag: 'door', pattern: /\b(door (creak(s|ed)?|slam(s|med)?|open(s|ed)?|shut|bang(s|ged)?)|creak(s|ed)? open)\b/i },
  { tag: 'thunder', pattern: /\b(thunder|thunderclap|lightning struck)\b/i },
  { tag: 'rain', pattern: /\b(rain (fell|poured|drummed|lashed|tapped|beat)|downpour|rainstorm)\b/i },
  { tag: 'wind', pattern: /\b(wind (howled|blew|whistled|gusted|roared)|gale)\b/i },
  { tag: 'footsteps', pattern: /\b(footstep(s)?|steps (came|approached|hurried)|walked (away|toward)|crept)\b/i },
  { tag: 'bell', pattern: /\b(bell(s)? (rang|tolled|chimed)|church bell|doorbell)\b/i },
  { tag: 'clock', pattern: /\b(clock (ticked|chimed|struck)|ticking clock)\b/i },
  { tag: 'waves', pattern: /\b(waves (crashed|rolled|slapped|broke)|surf|tide came in)\b/i },
  { tag: 'fire', pattern: /\b(fire (crackled|roared|popped)|campfire|crackling fire)\b/i },
  { tag: 'birds', pattern: /\b(birds (sang|chirped|called)|birdsong|seagulls)\b/i },
  { tag: 'water', pattern: /\b(splash(ed|es)?|drip(ped|ping)?|water (ran|rushed|gurgled))\b/i },
  { tag: 'glass', pattern: /\b(glass (shattered|broke)|shatter(ed|s)?|smash(ed)?)\b/i },
  { tag: 'heartbeat', pattern: /\b(heart (pounded|raced|beat)|heartbeat)\b/i },
  { tag: 'crash', pattern: /\b(crash(ed|es)?|slam(med)?|thud(ded)?|bang(ed)?)\b/i },
  { tag: 'whoosh', pattern: /\b(whoosh|swoosh|rushed past|whipped past)\b/i },
  { tag: 'laugh', pattern: /\b(laugh(ed|s|ing)?|giggle(d|s)?|chuckle(d|s)?)\b/i },
  { tag: 'music', pattern: /\b(music (played|swelled|started)|song played|piano played)\b/i },
];

/** Text of one scene: narration plus every dialogue line. */
export function sceneText(scene: Pick<MusicSceneInput, 'narration' | 'dialogue'>): string {
  return [scene.narration ?? '', ...(scene.dialogue ?? []).map((line) => line.text ?? '')].join(' ').trim();
}

export interface SfxHit {
  sceneIdx: number;
  tag: string;
  /** The matched words, so the UI can explain why. */
  trigger: string;
}

/**
 * One effect per scene: the script rarely needs two, and stacking them muddies
 * the voice. Ordered by the rule list, so the most specific rule wins.
 */
export function detectSfx(scenes: MusicSceneInput[], maxPerScene = 1): SfxHit[] {
  const hits: SfxHit[] = [];
  for (const scene of scenes) {
    const text = sceneText(scene);
    if (!text) continue;
    const found: SfxHit[] = [];
    for (const rule of SFX_RULES) {
      const match = rule.pattern.exec(text);
      if (!match) continue;
      found.push({ sceneIdx: scene.idx, tag: rule.tag, trigger: match[0] });
      if (found.length >= maxPerScene) break;
    }
    hits.push(...found);
  }
  return hits;
}

/** Turn detected hits into placements once a library track is known. */
export function placementsFromHits(
  hits: SfxHit[],
  resolve: (tag: string) => { id: string; title: string } | null,
): SfxPlacement[] {
  const out: SfxPlacement[] = [];
  for (const hit of hits) {
    const track = resolve(hit.tag);
    out.push({
      sceneIdx: hit.sceneIdx,
      trigger: hit.trigger,
      trackId: track?.id ?? null,
      title: track?.title ?? 'No matching effect in the library',
    });
  }
  return out;
}
