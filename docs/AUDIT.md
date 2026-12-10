# Repository Audit

Date: 2026-12-10
Scope: `E:\Projects\All working projects\App projects working\Lowend Ai App (working)`
Changes made by this audit: only this file. No application code was modified.

## Inputs and limitation

The attached 30-row requirements matrix was **not available** in this session (the earlier
attachment was dropped as oversized, and no copy exists in the repository). To avoid inventing
requirements, the matrix below is derived from the repository's own specification and build log:

- `docs/PROJECT_BRIEF.md` (product, modes, architecture, pipeline, non-negotiables)
- `docs/PROGRESS.md` (ordered milestones: Steps 0-14, 12A/12B, v2 reworks, and named milestones)
- `docs/DECISIONS.md` (D1-D93 implementation choices)

If the intended 30-row matrix differs, re-map these rows before acting on the statuses.

## Test suite results (run for this audit)

| Command | Result |
|---|---|
| `npx tsc --noEmit` | clean |
| `npx eslint .` | clean |
| `npx vitest run` | **79 files passed, 1 skipped; 881 tests passed, 1 skipped; 0 failed** |
| `npm run test:worker` | PASS — second run reused 10/10 cached steps (cache rows 10 -> 10) |
| `npm run test:e2e` | **20/20 Playwright tests passed** (2.7 min) |

No test failures. The skipped unit test is the opt-in Python runtime integration test
(`tests/integration/python-runtime.test.ts`).

---

## 30-row requirements matrix

Status legend: **Built** = implemented and covered by tests; **Partial** = implemented but a stated
part of the requirement is absent or unverified; **Missing** = no evidence.

| # | Requirement | Status | Evidence | What is missing |
|---|---|---|---|---|
| 1 | Project docs and written spec | Built | `docs/PROJECT_BRIEF.md`, `docs/DECISIONS.md`, `docs/PROGRESS.md`, `docs/USER_GUIDE.md`, `docs/ARCHITECTURE.md` | `docs/PROGRESS.md` is 1.7 MB with severe mojibake in older headings; not user-facing |
| 2 | Script format, parser, Script Doctor, scene ops | Built | `src/core/script/{parser,doctor,scenes,presets}.ts`; `tests/core/{golden,malformed,doctor,scenes}.test.ts` | None found |
| 3 | Electron + React + TS scaffold and build | Built | `package.json`, `scripts/build-electron.mjs`, `electron/{main,preload}.ts`, `src/renderer/App.tsx`; `tests/e2e/smoke.spec.ts` | None found |
| 4 | SQLite schema and migrations | Built | `src/core/db/{sqlite,migrate}.ts`, `src/core/db/migrations/001-014`; `tests/core/db.test.ts`, `tests/core/build-history.test.ts` | None found |
| 5 | Resumable job engine (pause/resume/cancel/cache/recovery) | Built | `src/core/jobs/{engine,store,types}.ts`; `tests/core/jobs-{engine,store}.test.ts`; `tests/e2e/{demo-job,recovery}.spec.ts` | None found |
| 6 | Settings, theme, output folder, i18n | **Partial** | `electron/settings-store.ts`, `src/core/settings/{schema,validate}.ts`, `src/renderer/i18n/en.json` (1102 keys); `tests/core/settings.test.ts`, `tests/ui/settings-d.test.tsx` | Non-negotiable "UI strings in i18n from day one" is not met: ~169 literal UI strings remain in `.tsx` files (see Findings 3) |
| 7 | Secret storage and key handling | Built | `electron/secret-store.ts` (safeStorage only, ciphertext, hints, 0600, no plaintext fallback), `src/core/logging/redact.ts`, `src/core/settings/export.ts`; `tests/electron/secret-store.test.ts`, `tests/core/security.test.ts`, key e2e in `tests/e2e/smoke.spec.ts` | Caveats in Findings 5 (worker least privilege, worker literal redaction, Pixabay URL-in-error) |
| 8 | Create UI, Script Writer, Improve, Hook Doctor | Built | `src/renderer/features/script/CreateView.tsx`, `src/core/ai/{scriptWriter,improveScript,hookDoctor,validate}.ts`; `tests/core/{ai-services,ai-prompts}.test.ts`, `tests/ui/{ai-panels,script-workspace}.test.tsx` | LLM output uses hand-written validation, not a formal schema (Finding 4) |
| 9 | Provider abstraction, catalog, errors, retry, failover | Built | `src/core/providers/{types,router,catalog,registry,errors}.ts`, `resources/catalog.json` (24 offerings); `tests/core/providers*.test.ts`, `tests/core/catalog-resource.test.ts` | Live vendor calls not exercised in this environment |
| 10 | Cost shown before spend; ledger of estimated vs actual | **Partial** | `src/core/costs/{estimator,ledger}.ts`, `src/core/build/estimate.ts`, badges in AI/visuals/music panels, Build pre-flight; `tests/core/cost-ledger.test.ts`, `tests/core/build.test.ts` | Voice Studio narration and Character portrait generation expose **no pre-call estimate**. Per-asset cost is not stored: `VisualAssetInfo`/`NarrationSegment` store provider/model/prompt but no cost; ledger is per project/action |
| 11 | Narration engines (Edge, Kokoro, cloud) | Built | `src/core/narration/*`, `src/core/providers/tts/adapters.ts`, `electron/tts-synth.ts`; `tests/core/{narration,tts-adapters}.test.ts`, `tests/e2e/voice-studio.spec.ts` | Live Kokoro ONNX/cloud calls not verified here |
| 12 | Voice Studio: templates, per-character voices, audition, autosave | Built | `src/renderer/pages/VoiceStudioPage.tsx`; `tests/ui/voice-studio.test.tsx`, `tests/e2e/voice-studio.spec.ts` | None found |
| 13 | Captions, whisper timestamps, SRT | Built | `src/core/audio/{srt,whisper}.ts`, captions job; `tests/core/{audio,narration}.test.ts` | Live whisper.cpp run not verified here |
| 14 | Budget visuals: stock, AI stills, pacing, no-scene-left-behind | Built | `src/core/visuals/{pacing,service,prompt}.ts`, image/stock adapters; `tests/core/{visuals-plan,visuals-fill,providers-adapters}.test.ts` | Live Pixabay/Pexels/OpenRouter/fal calls not verified |
| 15 | Character Studio, Places, reference images | Built | `src/core/characters/{service,store,job}.ts` (places live in the same store); `tests/core/characters.test.ts`, `tests/ui/characters.test.tsx` | Live reference-model calls not verified |
| 16 | Timeline compiler and MP4 render (FFmpeg, encoder probe) | Built | `src/core/render/{timeline,build,compiler,service,job}.ts`, `electron/worker/*`; `tests/core/render.test.ts`, `tests/electron/ffmpeg-run.test.ts`, `npm run test:worker` | Real GPU/CPU render was not executed in this environment |
| 17 | Music and sound effects | **Partial** | `src/core/music/*`, `electron/music-library.ts`, Build preview via `compileAudioPreview`; `tests/core/{music,music-import}.test.ts`, `tests/ui/music-panel.test.tsx` | Cloud music/SFX generation is absent: registry has only `comfyMusicAdapter`; catalog `replicate/musicgen` and `replicate/audiogen-sfx` are `enabled:false` with "adapter not implemented". Library, own files, local ACE-Step and mixing are built |
| 18 | Look: style presets, grade, effects, captions, watermark, style library | Built | `src/core/look/*`, `src/core/ai` reference images; `tests/core/look.test.ts`, `tests/ui/look.test.tsx` | Live grade/watermark render not verified |
| 19 | Shot Builder and Auto Director | Built | `src/core/shots/*`, `src/renderer/features/shots/ShotsPanel.tsx`; `tests/core/shots.test.ts` | None found |
| 20 | Scene-level editing and per-scene rebuild | Built | `src/core/scene-edit/*`, `forceScenes`/`placeholders` in `src/core/render/job.ts`; `tests/core/scene-edit.test.ts`, `tests/ui/render.test.tsx` | None found |
| 21 | Seasons, formats, hooks, long-form modes | Built | `src/core/{seasons,formats,hooks,longform}/*`; `tests/core/{seasons,formats,hooks,longform}.test.ts`, `tests/ui/{seasons,formats,longform}.test.tsx` | Two hook analyzers overlap (Finding 1) |
| 22 | Batch queue | Built | `src/core/batch/*`, `src/renderer/pages/BatchPage.tsx`; `tests/core/batch.test.ts` | None found |
| 23 | Data folder layout and storage manager | Built | `src/core/paths/{layout,versioning}.ts`, `electron/storage-service.ts`, `features/storage/*`; `tests/core/{paths-layout,versioning}.test.ts`, `tests/ui/storage.test.tsx` | None found |
| 24 | Process supervisor, Windows Job Object, Python runtime | Built | `src/core/process/{supervisor,job-object}.ts`, `src/core/python/installer.ts`; `tests/core/{process-supervisor,python-installer}.test.ts`, `tests/integration/python-runtime.test.ts` (opt-in), `tests/e2e/orphans.spec.ts` | Python integration test is opt-in and was skipped |
| 25 | Model manager, queue, downloader, catalog | Built | `src/core/models/*`, `resources/model_catalog_v2.json`; `tests/core/model-*.test.ts` | Two catalogs (`model_catalog.json` tested, `_v2` used at runtime); live Hugging Face HEAD/download not verified (Finding 1) |
| 26 | Local providers (ComfyUI image/video/music, Ollama, Kokoro, whisper) | Built | `src/core/providers/comfy/*`, `src/core/comfy/manager.ts`, `src/core/providers/llm/ollama.ts`, `workflows/manifest.json`; `tests/core/{comfy-workflows,model-comfy-paths,model-ollama}.test.ts` | Live ComfyUI/Ollama endpoints not verified here |
| 27 | Design system, accessibility, copy, no developer text | **Partial** | `src/renderer/design-system/index.tsx`, legacy wrappers in `components/{Button,Page}.tsx`, token sweep (0 slate/indigo/rose/emerald/amber classes), skip link, reduced motion, patient status roles; `tests/e2e/{ui-kit,journey}.spec.ts` | Developer wording remains in `SetupPills` ("Worker ready", "Job worker: …") and `DemoJobPanel` ("job engine … worker offline"); ~169 literal UI strings remain |
| 28 | Accounts, ledger, Pro, licences, packaging, QA, release security | **Partial** | `src/core/license/*`, `src/renderer/pages/{AccountsPage,LedgerPage,ProPage}.tsx`, `.github/workflows/{release,security}.yml`, `scripts/{package,check-fuses}.mjs`, `docs/{PACKAGING,QA}.md`; `tests/core/{license,security}.test.ts`, `tests/ui/{accounts,pro}.test.tsx` | No code-signing certificate; unsigned builds are refused unless `LOWEND_ALLOW_UNSIGNED=1`; signed release not run |
| 29 | Stepper, storyboard workbench, timeline editor, Shorts, dubbing, interchange, seasons UI, style library | Built | `src/renderer/features/script/{StageStepper,StoryboardWorkbench}.tsx`, `features/render/{TimelineEditor,ShortsPanel}.tsx`, `features/narration/DubbingPanel.tsx`, `src/core/editor/*`, `src/renderer/pages/SeasonsPage.tsx`; `tests/ui/{stage-stepper,timeline,seasons}.test.tsx`, `tests/core/editor.test.ts` | None found |
| 30 | Build stage: pre-flight, modes, live progress, failures, result, history | Built | `src/core/build/*`, `src/core/render/job.ts`, `src/renderer/features/render/RenderPanel.tsx`, migration 014, `lowend-media` scheme; `tests/core/{build,build-history,perf}.test.ts`, `tests/ui/render.test.tsx`, `tests/e2e/{journey,build-failures}.spec.ts` | Live CPU/GPU build not executed here |

Summary: **25 Built, 5 Partial, 0 Missing**.

---

## Findings

### 1. Duplicated features and overlapping implementations

| Duplication | Evidence | Risk |
|---|---|---|
| Two hook scorers | `src/core/hooks/analyze.ts:185` (`analyzeHook`, used by `features/hooks/HookPanel.tsx`) and `src/core/ai/hookDoctor.ts:50` (`runHookDoctor`, used by `features/ai/AiReview.tsx:38`) | Two different scores for the same script; thresholds can disagree |
| Two flow/stage models | `src/renderer/lib/flow.ts:5` (dead) duplicates `src/core/flow/status.ts:3` | Dead copy can drift; stage order now lives in two files |
| Two render-settings UIs | Dead `src/renderer/features/render/RenderSettingsPanel.tsx:14` vs the render section in `src/renderer/pages/SettingsPage.tsx` | Edits to one UI never reach the other; dead panel also duplicates field styles |
| Two engine-status components | Dead `src/renderer/components/EnginePills.tsx` vs live `components/SetupPills.tsx` | Duplicate status logic and wording |
| Two model catalogs | `resources/model_catalog.json` (validated by `tests/core/model-catalog.test.ts:6`) vs `resources/model_catalog_v2.json` (runtime, `electron/main.ts:2744`) | Same 18 ids today, but the runtime file is not schema-tested; future edits can silently break downloads |
| Two narration default blocks | `src/core/settings/schema.ts:29-30,84` and `electron/worker/job-worker.ts:142` | Default voices can diverge between UI and worker |
| Two audio-mix chains | `src/core/render/compiler.ts:291/319` (final MP4) and `:564/587` (`compileAudioPreview`) implement the same sidechain+loudnorm logic twice | A fix to ducking/loudness must be made twice; previews can drift from the final mix |
| Two cost estimators | `src/core/costs/estimator.ts` (per-action) and `src/core/build/estimate.ts` (build range) | Different pricing rules for the same providers; review when prices change |

Not considered duplication: `visuals.fill` and `characters.generate` both call image providers but
create different assets; `formats/writer` and `ai/scriptWriter` write different content types.
No pair of generators produces the same artifact today: the two script writers target different
formats, the two image jobs target scene pictures versus character sheets, and music is either picked
from a library or generated by ACE-Step, never both for the same cue.

### 2. Dead code

Detected by scanning every `src` module against all imports in `src`, `electron`, `scripts`, `tests`:

| File | Evidence |
|---|---|
| `src/renderer/components/EnginePills.tsx` | No imports anywhere; header uses `SetupPills` |
| `src/renderer/features/render/RenderSettingsPanel.tsx` | No imports; SettingsPage owns the render section |
| `src/renderer/lib/flow.ts` | No imports after the single-stage stepper; `core/flow/status.ts` is used instead |

The earlier `components/FlowRail.tsx` was already removed. No other orphaned `src` modules were
found.

### 3. Hard-coded model ids

- Default narration voices and provider: `src/core/settings/schema.ts:29-30,84`
  (`edge`, `en-US-AriaNeural`, `en-US-GuyNeural`), duplicated in `electron/worker/job-worker.ts:142`.
- Shipped model ids are data files, not code: `resources/catalog.json` (24 offerings, including ids
  such as `openai/gpt-6.1-terra` and `gemini/gemini-4-hydrogen` that could not be live-verified from
  this machine) and `resources/model_catalog_v2.json` (18 items). The model catalog's own `_readme`
  admits URLs were not verified from the research sandbox and must be HEAD-checked at runtime.
- ComfyUI workflow ids are catalog/manifest data (`comfy:image_flux2_klein`,
  `comfy:video_wan22_5b_ti2v`, `comfy:music_ace_step`) in `workflows/manifest.json` and
  `resources/catalog.json`; code only strips the `comfy:` prefix (`src/core/providers/comfy/adapters.ts:21`).
- Provider test endpoints and key formats are hard-coded in `electron/secret-store.ts:30-80`
  (`KEY_CHECKS`, `KEY_FORMATS`).

### 4. Hard-coded limits

| Limit | Value | Location |
|---|---|---|
| Preview scenes | 3 | `src/shared/timeline.ts:9` |
| Max scene length | 25 s | `src/core/script/types.ts:4` |
| Reference images per style | 6 | `src/shared/look.ts:183` |
| Batch items / minutes | 200 / 60 | `src/shared/batch.ts:38-39` |
| Music/SFX import size | 200 MB | `src/core/music/import.ts:8` |
| Doctor repair problems | 25 | `src/core/ai/scriptWriter.ts:9` |
| LLM token clamps | 700–16,000; 600–3,000 | `src/core/ai/requests.ts:17,80` |
| Pre-flight voice-cost sample | 80,000 chars | `electron/main.ts:1376` |
| Disk heuristic | 1.6 MB/s output + 1.5 MB/picture, ×1.15 | `electron/main.ts:1417` |
| Path length / hash verify | 4096 / 64 MB | `src/core/security/path-policy.ts:18`, `src/core/paths/layout.ts:23` |
| Diagnostics cap | 2 MB per file | `electron/main.ts:521` |
| Worker log capture | 32 MB | `electron/worker/job-worker.ts:486` |
| Download time estimate | 20 MB/min | `src/core/models/manager.ts:226` |
| Retry attempts | 3 | `src/core/providers/errors.ts:130` |
| Cache cap | 2 GB (64 MB–500 GB) | `src/core/settings/schema.ts:108,217-218` |
| Worker message backlog | 50 | `electron/worker-host.ts:32` |
| Supervisor logs | 5 MB × 3 | `src/core/process/supervisor.ts:106-107` |

Most are deliberate safety clamps; only the user-visible ones (preview scenes, batch/import caps,
retries) merit settings or documentation.

### 5. LLM output validation

- Lenient extraction: `src/core/ai/json.ts` (`extractJsonObject`, `stripFences`) takes the first
  balanced JSON object; invalid JSON returns `null`.
- Script Writer/Improve: output is plain text, then validated by the deterministic Script Doctor
  (`src/core/ai/scriptWriter.ts:30-75`, `improveScript.ts:24-40`, `validate.ts`). A generated script
  is only reported usable after Doctor validation; a repair pass is attempted once.
- Hook Doctor (the only structured LLM output) is validated by hand-written coercion, not a schema:
  `parseHookReport` (`src/core/ai/hookDoctor.ts:25-60`) checks object/array/string shapes, clamps the
  score, and throws `ProviderError` when the report is unusable. Unknown fields are silently ignored.
- No `zod`/JSON-Schema validation is applied to LLM answers, although the codebase already uses zod
  for IPC and catalog parsing. This is a consistency gap rather than an immediate unvalidated-use
  bug: the hook report cannot be used without passing `parseHookReport`.
- Provider HTTP responses (image/stock/TTS) are `JSON.parse`d without schema validation
  (`src/core/providers/{image/images,stock/stock,tts/adapters}.ts`); those are vendor APIs, not LLM
  output, but malformed responses surface as generic errors.

### 6. Secrets handling

Strong points (verified):

- Keys are encrypted with Electron `safeStorage`; no plaintext fallback; ciphertext file is written
  with mode `0600`; only masked hints are listed (`electron/secret-store.ts`).
- Keys are never in the database or job params; main pushes them to the worker in memory only
  (`src/shared/worker-protocol.ts`, `electron/main.ts:2451`).
- Logs and diagnostic bundles run through `redactSecrets` plus literal secrets registered on save
  (`electron/logger.ts`, `electron/main.ts:727`, diagnostics at `:509-540`).
- Settings export strips secret-like fields (`src/core/settings/export.ts`).
- Renderer makes no provider calls (grep for `fetch(`/API URLs in `src/renderer` is empty) and only
  sends a typed key once over `keys:set` (schema cap 16,384 chars).

Weak points:

1. **Worker receives every provider key** (`ai.allKeys(...)` at `electron/main.ts:2451`), not only the
   keys needed by queued jobs. A compromised worker gets all keys at once.
2. **Worker redaction is pattern-only.** `electron/worker/job-worker.ts:105` calls
   `redactSecrets(message)` with no literal secrets, unlike the main logger's `addSecret`. A
   non-standard key echoed by a provider could reach worker logs.
3. **Pixabay key is in the URL query** (`electron/secret-store.ts` `KEY_CHECKS.pixabay`). The
   test-connection catch returns `error.message` to the UI without `redactSecrets`; a fetch error
   that includes the URL would display the key.
4. Provider endpoints and key regexes are hard-coded in the same file, so adding a provider requires
   editing core code rather than catalog data.

### 7. Sora references

No intentional Sora references exist in `src`, `electron`, `tests`, `docs`, or `resources` JSON.
A case-insensitive scan matched only incidental bytes: a base64 line in vendored
`resources/python/get-pip.py` (contains `sora` inside an encoded blob) and the string table of the
vendored `resources/tools/7zip/7za.exe`. No Sora model, adapter, catalog entry, UI string, or test
reference was found.

---

## Prioritised fix list

### P0 — correctness and stated non-negotiables

1. **Store cost per asset.** Add cost (and model/params where absent) to `visual_assets` and
   narration segments, or link ledger rows to asset ids, to satisfy non-negotiable #3
   ("every asset stores provider, model, parameters, cost").
2. **Show estimates before every paid call.** Voice Studio narration and Character portrait
   generation currently have none; reuse `CostBadge`/`useAiEstimate` and require confirmation.
3. **Remove developer wording from the UI.** `SetupPills` ("Worker ready", "Job worker: …") and
   `DemoJobPanel` ("job engine … worker offline") violate the copy requirement; move technical
   detail behind Setup Center.

### P1 — architecture and safety

4. Implement cloud music/SFX adapters or hide/disable the `cloud` music source until they exist
   (currently only local ComfyUI ACE-Step exists).
5. Delete dead files (`EnginePills.tsx`, `RenderSettingsPanel.tsx`, `lib/flow.ts`) and keep one stage
   model (`core/flow/status.ts`).
6. Consolidate the two model catalogs and validate the runtime v2 catalog in tests; retire v1 or
   generate v2 from it.
7. Schema-validate the Hook Doctor JSON (zod, already a dependency) and provider API responses;
   keep the Script Doctor gate for scripts.
8. Harden worker secrets: send only keys required per job, register literal secrets in the worker
   redactor, and redact `test()` error messages.
9. Reuse one audio-mix builder for `compileTimeline` and `compileAudioPreview` so previews and the
   final MP4 cannot drift.

### P2 — polish and verification

10. Move the remaining ~169 literal UI strings into `en.json` (and any other locales).
11. Promote user-visible hard-coded limits (preview scene count, batch caps, import size, retry
    attempts) into Settings or document them in the guide.
12. Trim and repair `docs/PROGRESS.md` (1.7 MB, widespread mojibake) so docs are readable and
    searchable.
13. Complete release verification: code-signing certificate, signed workflow run, and live
    smoke tests against Hugging Face, ComfyUI, Ollama, and paid providers.

## Method notes

- Orphan detection: every `src/**/*.ts(x)` candidate was matched against imports in `src`,
  `electron`, `scripts`, and `tests`; only three files had zero references.
- Literal-UI scan: JSX text nodes and `title`/`placeholder`/`aria-label`/`alt` attributes that do not
  call `t()`; 169 hits, listed by file:line in the scan output used for this report.
- Duplication was confirmed by reading both implementations, not only by name similarity.
- No code was changed except adding this document.
