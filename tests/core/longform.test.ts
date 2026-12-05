import { describe, expect, it } from 'vitest';
import {
  analyzeScreenplay,
  characterCues,
  contentWarnings,
  estimateSequenceCost,
  microDramaIssues,
  suggestBeatSheet,
  suggestMicroDramaArc,
} from '../../src/core/longform/planner';
import { DEFAULT_LONG_FORM } from '../../src/shared/longform';

const SCREENPLAY = `ACT 1
SEQUENCE 1
INT. KITCHEN - NIGHT
MIA: We should not open it.
NARRATOR: The door rattles.

EXT. STREET - DAWN
MIA: Too late.
ACT 2
SEQUENCE 2
INT. CAR - DAY
MIA: Drive.`;

describe('long-form planner', () => {
  it('recognises acts, sequences and scene headings', () => {
    const structure = analyzeScreenplay(SCREENPLAY);
    expect(structure.acts).toHaveLength(2);
    expect(structure.acts[0].sequences).toHaveLength(1);
    expect(structure.acts[0].sequences[0].sceneCount).toBe(2);
    expect(structure.acts[1].sequences[0].sceneCount).toBe(1);
    expect(structure.sceneCount).toBe(3);
  });

  it('detects character cues without treating headings as characters', () => {
    expect(characterCues(SCREENPLAY)).toEqual(expect.arrayContaining(['MIA', 'NARRATOR']));
  });

  it('enforces the micro-drama hook, cliffhanger and episode range', () => {
    const issues = microDramaIssues({
      ...DEFAULT_LONG_FORM.micro,
      hook: '',
      cliffhanger: '',
      episodeSeconds: 30,
      episodeCount: 5,
    });
    expect(issues.join(' ')).toContain('hook');
    expect(issues.join(' ')).toContain('cliffhanger');
    expect(issues.join(' ')).toContain('60–120');
    expect(issues.join(' ')).toContain('10–60');
  });

  it('warns about real people and copyrighted characters', () => {
    expect(contentWarnings('a Batman crossover with a real person').join(' ')).toMatch(/copyrighted|real person/i);
    expect(contentWarnings('an original lighthouse keeper')).toEqual([]);
  });

  it('plans beats, season arcs and cost ranges', () => {
    expect(suggestBeatSheet(DEFAULT_LONG_FORM.film)).toHaveLength(3);
    const arc = suggestMicroDramaArc({ ...DEFAULT_LONG_FORM.micro, episodeCount: 12 });
    expect(arc).toHaveLength(12);
    expect(arc[0]).toContain('first 3 seconds');
    expect(arc[11]).toContain('cliffhanger');
    expect(estimateSequenceCost(4)).toEqual({ low: 0.32, high: 0.96 });
  });
});
