# Build Stage — Code Review Findings

> Status: all eight findings below were fixed in the follow-up polish pass (cap on failed calls,
> per-scene placeholder, preview estimate, migration backfill, zero-cost range, scene focus, unused
> exports/duplicated scheme, toast tone). Kept as a record of what was reviewed.

Review scope: uncommitted working-tree changes for the Build stage (1,557 insertions / 288 deletions across 35 files).
Reviewed tracks: security, performance, business logic, deploy safety, duplication, dead code.
No files were changed by the review. Findings below are ordered by severity.

| # | Severity | Location | Issue |
|---|----------|----------|-------|
| 1 | WARNING | `src/core/render/job.ts:186` | Spending cap is not enforced when a paid call fails |
| 2 | WARNING | `src/core/render/job.ts:230` | "Use placeholder" only applies when every scene in a group is a placeholder |
| 3 | WARNING | `electron/main.ts:1387` | Preview pre-flight prices full-script voice and full duration |
| 4 | WARNING | `src/core/db/migrations/014-build-history.ts:9` | Existing preview rows become `mode='full'` |
| 5 | SUGGESTION | `src/core/build/estimate.ts:63` | Zero-cost estimate renders as `$0 – $0.000` |
| 6 | SUGGESTION | `src/renderer/pages/NewVideoPage.tsx:173` | Clicking a scene square ignores the scene index |
| 7 | SUGGESTION | `src/core/build/progress.ts:202` | Unused exports and a duplicated media-scheme literal |
| 8 | SUGGESTION | `src/renderer/features/render/RenderPanel.tsx:742` | Failure toast uses success styling |

---

## 1. [WARNING] Spending cap is skipped on failed paid calls

**Location:** `src/core/render/job.ts:186` (catch return), check at `:192`; same pattern at `:247`.

**Problem.** `enforceCap()` runs only after a voice or picture call succeeds. When a provider call throws, the step returns `{ failed: true }` from the catch block without checking spend. The cost ledger records failed attempts too, so a run that keeps failing while billing can exceed the optional cap without ever stopping.

**Main reason (root cause).** Cap enforcement was implemented inside each step's success path instead of as a job-level invariant. The failure branch returns before reaching the check, so there is no single place that guarantees "spend <= cap after every paid attempt."

**Evidence.** `enforceCap()` at `job.ts:192` and `job.ts:247`; the failure return at `job.ts:186` bypasses both.

**Suggested direction.** Move the cap check into a `finally` around each paid attempt (or into the job engine after every step), so both success and failure settle before the check. Let the cap error propagate to stop the job.

---

## 2. [WARNING] "Use placeholder" does not place a placeholder for one failed scene

**Location:** `src/core/render/job.ts:230` (group check) and `src/core/render/build.ts` (placeholder fallback only when no groups remain).

**Problem.** The picture step skips the provider only when *every* scene in the group is in `placeholders`. `plannedGroups` only uses `options.placeholderPath` when `groups.length === 0`. A single failed scene that shares a picture group with normal scenes therefore still calls the provider and never receives the neutral placeholder image, even though the UI reports "Use placeholder".

**Main reason (root cause).** The placeholder decision is modelled as a per-step provider result, but the timeline reads media from the stores (`VisualStore` / scene audio), not from step results. There is no channel that carries "this scene used a placeholder" into `TimelineOptions` or persists a placeholder asset for one scene/group.

**Evidence.** `groupScenes.every((idx) => placeholders.has(idx))` at `job.ts:230`; placeholder group only when `groups.length === 0` in `build.ts`; `RenderPanel` sends `placeholders: [idx]` for one scene.

**Suggested direction.** Persist a placeholder asset for the accepted scene/group (for example a `VisualStore` override), or add a `placeholderScenes` set to `TimelineOptions` and let `plannedGroups` emit a placeholder clip for those scenes.

---

## 3. [WARNING] Preview pre-flight prices the whole script

**Location:** `electron/main.ts:1363` (character total) and `:1387` (per-scene voice cost); `src/renderer/features/render/RenderPanel.tsx:160/181` (duration).

**Problem.** `chars` is summed over all parsed scenes, then `voicePerSceneUsd = voiceCost / coverCount`, and `estimateBuild` multiplies by `sceneCount = coverCount` — so a 3-scene preview is priced as the whole script's voice. On the renderer side, `videoDurationSec` is `expectedDuration` over all scenes, so the preview's time estimate is the full video's time. The plan is default "Preview first", so this is the number users see most.

**Main reason (root cause).** The preflight builder mixes two scene sets: the picture plan is computed for `coverCount` scenes, while voice cost and duration are computed from the full script. Splitting a full-script cost by the preview count and multiplying it back up restores the full total.

**Evidence.** `chars` reduce at `main.ts:1363`; `voicePerSceneUsd` at `main.ts:1387`; `videoDurationSec: expectedDuration` at `RenderPanel.tsx:181`.

**Suggested direction.** Derive the covered scene list first, then compute character totals and duration from that same list before calling `estimateBuild`.

---

## 4. [WARNING] Existing preview renders are relabelled as full builds

**Location:** `src/core/db/migrations/014-build-history.ts:9`.

**Problem.** The migration adds `mode TEXT NOT NULL DEFAULT 'full'`, so every pre-existing row — including rows with `preview = 1` — reads back as `mode: 'full'` through `RenderStore.toRecord`. After upgrade, the build history mislabels past previews.

**Main reason (root cause).** SQLite cannot give an `ADD COLUMN` a conditional default, and the migration did not backfill `mode` from the existing `preview` flag.

**Evidence.** `ALTER TABLE renders ADD COLUMN mode TEXT NOT NULL DEFAULT 'full'`; `toRecord` prefers `row.mode` over `row.preview`.

**Suggested direction.** Add `mode` as nullable and derive it from `preview` when null, or run `UPDATE renders SET mode = 'preview' WHERE preview = 1` in the same migration.

---

## 5. [SUGGESTION] Zero-cost estimate renders as `$0 – $0.000`

**Location:** `src/core/build/estimate.ts:63`.

**Problem.** The low end special-cases `0` to `'$0'`, while the high end always uses `toFixed`, producing `$0 – $0.000` for the very common free build (Edge voice + stock pictures). The `low === high` collapse never triggers.

**Main reason (root cause).** Asymmetric zero-handling: one formatter branch bypasses `toFixed`, the other does not.

**Evidence.** `const low = estimate.lowUsd === 0 ? '$0' : ...; const high = '$${...toFixed(...)}'`.

**Suggested direction.** Format both ends with one helper and compare the rounded values before deciding whether to show a range.

---

## 6. [SUGGESTION] Scene-square click does not open that scene

**Location:** `src/renderer/pages/NewVideoPage.tsx:173`.

**Problem.** `RenderPanel` passes `scene.idx` to `onOpenScene`, but the page handler ignores it and only switches to the storyboard view. The spec says clicking a square opens that scene, so the index is discarded.

**Main reason (root cause).** `StoryboardWorkbench` keeps its scene selection in internal state with no external "focus this scene" input, so the page has nowhere to put the index and drops it.

**Evidence.** `onClick={() => onOpenScene?.(scene.idx)}` in `RenderPanel.tsx:610`; `onOpenScene={() => workspace.setView('board')}` in `NewVideoPage.tsx:173`.

**Suggested direction.** Add a `focusScene` value to the workspace and have `StoryboardWorkbench` select it on mount/change.

---

## 7. [SUGGESTION] Unused new exports and a duplicated media-scheme literal

**Location:** `src/core/build/progress.ts:202` (`failedScenes`, `BUILD_STAGES`), `src/shared/build.ts:93` (`BuildHistoryEntry`), `src/shared/media.ts:3` (`MEDIA_SCHEME`).

**Problem.** `failedScenes()`, `BUILD_STAGES` and `BuildHistoryEntry` are added but never imported. `MEDIA_SCHEME` is exported yet `electron/main.ts` hardcodes `'lowend-media'` in the CSP (`:182`), scheme registration (`:203`) and handler (`:2545`), so the constant does not prevent drift.

**Main reason (root cause).** Helpers were exported in anticipation of reuse, and the shared scheme constant was introduced after the main-process strings had already been written literally.

**Evidence.** Grep finds no consumers for the three exports; three literals in `main.ts`.

**Suggested direction.** Remove unused exports; import `MEDIA_SCHEME` in `main.ts` (CSP, registration, handler) or keep it private to `media.ts`.

---

## 8. [SUGGESTION] Failure toast uses success styling

**Location:** `src/renderer/features/render/RenderPanel.tsx:742`.

**Problem.** The done and failed toast strings render in the same emerald "success" container, so `build.toastFailed` appears as a green success message.

**Main reason (root cause).** Toast state is a single string with no tone, and one style block serves both outcomes.

**Evidence.** `toBe('build.toastFailed')` path sets `toast`; the JSX at `:742` always uses emerald classes.

**Suggested direction.** Store `{ text, tone }` and apply the rose/danger classes for failures.

---

## Track notes

- **Security:** no high-confidence findings. The `lowend-media` handler rejects traversal/absolute targets outside the configured output folder, the scheme is registered as privileged before app ready, and the new IPC channels use the existing sender guard with a JSON-object schema.
- **Performance:** no high-confidence findings. `mapBuildProgress` recomputes per job event but is linear and bounded; pre-flight re-runs on scene/script changes, which is acceptable while the Build panel is open.
- **Deploy safety:** finding 4 is the only historical-data concern; migration 014 otherwise adds nullable-safe defaulted columns and runs inside the migration transaction.
- **Duplication / dead code:** consolidated into finding 7.
- **Not verifiable here:** a real FFmpeg render, `<video>` playback through `lowend-media`, and the OS notification/sound path (no media or OS shell in this environment).
