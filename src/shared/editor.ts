import type { CaptionWord } from './timeline';

export type EditorTrack = 'captions' | 'pictures' | 'voice' | 'clipAudio' | 'sfx' | 'music';

export interface EditorClip {
  id: string;
  track: EditorTrack;
  startSec: number;
  durationSec: number;
  label: string;
  path?: string;
  sceneIdx?: number | null;
  text?: string;
  linked?: boolean;
  media?: 'still' | 'video';
  previewUrl?: string;
}

export interface EditorTimeline {
  projectId: string;
  aspect: '16:9' | '9:16';
  durationSec: number;
  clips: EditorClip[];
  captions: CaptionWord[];
}

export interface TimelineIssue {
  id: string;
  clipId?: string;
  severity: 'error' | 'warning';
  message: string;
  fix?: 'trim-overlap' | 'fill-gap' | 'unlink-voice' | 'remove-empty' | 'sort-captions';
}

export type ShortClipCount = 3 | 5 | 7 | 10;

export interface ShortItem {
  index: number;
  title: string;
  description: string;
  hashtags: string[];
}

export interface ShortsPlan {
  clipCount: ShortClipCount;
  aspect: '9:16';
  items: ShortItem[];
}

export interface DubPlan {
  targetLanguages: string[];
  narratorVoice: string;
  multilingualVoiceRequired: boolean;
  steps: string[];
}
