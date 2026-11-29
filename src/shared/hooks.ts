// Hook detection: how well do the first seconds of a script stop a scroll?
// Deterministic rules first (no key, no network), so the score exists even
// offline and is the same every time the same script is analysed. The trailer
// generator uses the same scoring to pick its opening beat.
export interface HookSignal {
  id: string;
  /** Weight applied when the signal fires. */
  weight: number;
  /** True when the signal helps the hook. */
  positive: boolean;
  /** What was found, shown to the user. */
  evidence: string;
  /** i18n key explaining the signal. */
  labelKey: string;
}

export interface HookAnalysis {
  /** 0–100. */
  score: number;
  verdict: 'weak' | 'ok' | 'strong';
  /** The opening line(s) the score was computed from. */
  opening: string;
  /** Estimated seconds of spoken opening. */
  openingSec: number;
  signals: HookSignal[];
  /** One-line advice, empty when nothing needs fixing. */
  advice: string[];
}

export const HOOK_WINDOW_SEC = 15;

export interface HookDetectInput {
  script: string;
  /** Title, used by the "does the first line echo the title" check. */
  title?: string;
}

export interface HookDetectApi {
  analyze(input: HookDetectInput): Promise<HookAnalysis>;
}
