import type { NarrationSceneInput, NarrationSettings, VoiceRef } from '../../shared/providers';

export interface PlannedSegment {
  /** "narration" or the speaker name. */
  role: string;
  text: string;
  voice: VoiceRef;
}

function speakerVoice(settings: NarrationSettings, speaker: string): VoiceRef {
  if (settings.mode === 'per-character') {
    const saved = settings.characters[speaker];
    if (saved)
      return { provider: saved.provider, voice: saved.voice, speed: saved.speed ?? settings.storyteller.speed };
  }
  return settings.storyteller;
}

/** Turn one scene into the ordered list of lines that need audio. */
export function planScene(scene: NarrationSceneInput, settings: NarrationSettings): PlannedSegment[] {
  const out: PlannedSegment[] = [];
  const narration = scene.narration.trim();
  if (narration) out.push({ role: 'narration', text: narration, voice: settings.storyteller });

  for (const line of scene.dialogue) {
    const text = line.text.trim();
    if (!text) continue;
    out.push({ role: line.speaker, text, voice: speakerVoice(settings, line.speaker) });
  }
  return out;
}
