export interface EvalScriptSpec {
  id: string;
  title: string;
  mode: 'single' | 'micro_drama' | 'short_film' | 'kids_rhyme' | 'doodle';
  aspect: '16:9' | '9:16' | '1:1';
  script: string;
  characters: string[];
  places: string[];
}

export interface EvalAutoChecks {
  validPictures: boolean;
  captionsAligned: boolean;
  audioLoudnessInRange: boolean;
  noBlackFrames: boolean;
  correctAspectRatio: boolean;
  details: string[];
}

export interface EvalScriptResult {
  scriptId: string;
  title: string;
  passed: boolean;
  checks: EvalAutoChecks;
  sceneCount: number;
  captionMaxDriftMs: number;
  loudnessLufs: number;
  blackFrameCount: number;
  aspectRatio: string;
}

export interface EvalContactSheetEntry {
  id: string;
  entityType: 'character' | 'place';
  name: string;
  tag: string;
  appearances: string[];
  thumbnailDataUrl?: string;
  status: 'pending' | 'pass' | 'fail';
  notes: string;
}

export interface EvalRunRecord {
  id: string;
  appVersion: string;
  createdAt: number;
  autoPassed: number;
  autoTotal: number;
  manualPassed: number;
  manualFailed: number;
  scriptResults: EvalScriptResult[];
  contactSheet: EvalContactSheetEntry[];
  regressions: string[];
}

export interface EvalApi {
  scripts(): Promise<EvalScriptSpec[]>;
  listRuns(): Promise<EvalRunRecord[]>;
  runSuite(input?: { appVersion?: string }): Promise<EvalRunRecord>;
  updateReview(input: {
    runId: string;
    entryId: string;
    status: 'pending' | 'pass' | 'fail';
    notes: string;
  }): Promise<EvalRunRecord | null>;
}
