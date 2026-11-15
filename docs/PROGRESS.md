# Progress

## Step 0: Project docs

- [x] PROJECT_BRIEF.md, DECISIONS.md, PROGRESS.md, LICENSES.md

## Step 1: Script format, parser, Script Doctor

- [x] `src/core/script/` parser (never throws), Doctor with fixes, scene operations, serializer,
      presets, AI prompt builder — still present and covered by tests
- [x] Tests: golden scene splitting, 47 malformed inputs, Doctor, scene ops, AI prompt
- [~] The Step-1 Create/Storyboard React pages were replaced by the milestone-2 shell (their logic
  lived entirely in `src/core/script` and is unchanged). Rebuilding those screens on top of the
  job engine is the next product step.

## Step 2: Scaffold, storage, settings, job engine — **DONE, VERIFIED**

### Tooling

- [x] Electron 45 + React 18 + TypeScript 5.9 + Vite 7 + Tailwind 4 (`@tailwindcss/vite`)
- [x] ESLint 9 flat config + Prettier
- [x] Vitest 3 + jsdom + Testing Library
- [x] Playwright `_electron` smoke tests (no browser download needed)
- [x] esbuild bundling: `dist-electron/{main,preload,worker}.cjs`; Vite: `dist/renderer`
- [x] `npm run dev` starts Vite + bundles + launches Electron

### SQLite

- [x] Built-in `node:sqlite` (Node >= 22.5, Electron 45 ships Node 24) — no native compilation
- [x] Migration runner with `schema_migrations`, transactional, idempotent
- [x] Migrations: 001 projects/app_meta, 002 job engine (jobs, job_steps, step_cache, job_events)

### Job engine (separate worker process)

- [x] Worker forked with `ELECTRON_RUN_AS_NODE=1`; restarts on crash; graceful shutdown
- [x] Persistent queue with single-writer claim; statuses queued/running/paused/failed/done
- [x] Ordered steps; bounded retries with exponential backoff
- [x] Pause / resume / cancel via cooperative AbortSignal
- [x] Heartbeats (DB column + events)
- [x] Progress events pushed to the UI over IPC
- [x] Per-step result cache keyed by sha256 content hash — finished work is never repeated
- [x] Kill recovery: orphaned `running` jobs requeue at boot and resume at the first unfinished step

### Settings + secrets

- [x] Settings screen: theme (dark default + light), language (i18n scaffold, English), output folder
- [x] API keys page: `safeStorage` encryption, ciphertext-only file, masked hints, no logging
- [x] "Test connection" per provider (documented stub)

### Shell

- [x] Left sidebar: New video, Projects, Seasons, Setup, Settings, How to use
- [x] Placeholder pages for New video, Projects, Seasons; How to use is content-only
- [x] Setup: versions/paths + job engine demo
- [x] 10-step / 1 s demo job proving progress, pause, resume, kill-and-recover, cache

### Verification (all green: Node 26.8.1 / Electron 45.3.2 / Chromium 156 / SQLite 3.53.4)

- [x] `npm run typecheck` — 0 errors
- [x] `npm run lint` — 0 errors, 0 warnings
- [x] `npm test` — **127 tests in 11 files passing** (migrations rollback, queue claim, retry/backoff,
      pause/resume/cancel, cache reuse, kill recovery, ciphertext-only secrets, settings schema,
      i18n fallback, React shell)
- [x] `npm run test:worker` — the bundled worker process runs a real 10-step job to `done`; a second
      identical run reuses **10/10** cached steps
- [x] `npm run build` — `dist-electron/{main,preload,worker}.cjs` + `dist/renderer`
- [x] `npm run test:e2e` — **6 Playwright tests passing** against the real Electron binary: shell +
      six destinations, page navigation, dark→light theme persistence, API key save + stub connection
      test, demo job progress/pause/resume/done, and **hard-kill → relaunch → recovered job finishes**
- [x] Screenshots captured from the running app in `docs/screenshots/`

**Environment note:** this machine's shell exported `ELECTRON_RUN_AS_NODE=1`, which makes the Electron
binary run as plain Node. `tests/e2e/helpers.ts` strips that variable before launching. If the app
opens as a blank window from a terminal that has it set, unset it first.

## Step 3: Script DSL UI on the new shell — **DONE, VERIFIED**

The parser, Doctor, scene operations and AI-prompt builder already existed from Step 1 and stayed in
`src/core/script` unchanged; this step rebuilt the screens on the sidebar shell and re-proved the whole
format.

- [x] Create tab: mode (Single / Season / Rhyme), video type presets (Sleep / Short Story / Horror /
      Vertical), title + thumbnail, script box with live word count, duration and scene count
- [x] Script Doctor panel: line-numbered diagnostics with severity and one-click fixes
- [x] Copy AI prompt: single variant and season variant (cast block + episode script), clipboard with a
      selectable fallback when copying is blocked
- [x] Storyboard tab: one card per scene with narration, image prompt, dialogue, character/place tags
      and duration; reorder, split at cursor, merge with next, delete, inline edit
- [x] Send storyboard back to the script box; workspace state survives navigation to other pages
- [x] Tests: **158 unit/DOM tests** (12 files) — 58 malformed inputs that must never crash the
      parser, golden scene-splitting and full-format tests, Doctor fixes, scene operations, i18n
      fallbacks
- [x] Playwright: **8 e2e tests** — script → doctor → storyboard → merge → send back, one-click fix +
      AI-prompt copy, plus the earlier shell, demo-job and kill-recovery specs

## Step 4: Providers, Script Writer, hooks/improve, cost ledger — **DONE, VERIFIED**

### Provider layer (`src/core/providers`)

- [x] One interface per capability: `llm | image | video | tts | music | sfx | stock` (request types +
      `ProviderAdapter`), with id, capabilities, `estimateCost`, `run` → asset + actual cost
- [x] Normalised errors (`ProviderError`), retry policy with exponential backoff, failover to the next
      enabled provider, aggregate error carrying the whole attempt log
- [x] Editable catalog `resources/catalog.json` (user override in userData): providers, models, prices,
      capabilities, API protocol and auth style — nothing hard-coded
- [x] **Real adapters**: OpenRouter Responses API and Google Gemini generateContent (docs read Nov 2026,
      prices captured from both providers' current pricing pages)

### AI features (`src/core/ai`)

- [x] Script Writer: topic / minutes / tone / real-facts-or-fiction → DSL script, strict system prompt,
      Script Doctor validation, **one automatic repair pass**, both calls billed
- [x] Hook Doctor: 0–100 score, verdict, issues and 2–3 alternative hooks from strict JSON
- [x] Improve Script: rewrite with line **diff preview**, applied only on user confirmation

### Costs (`src/core/costs`)

- [x] `CostEstimator` (same request builders as the services) and `CostLedger` (migration 003)
- [x] Every attempt writes estimate + actual + status + error code per project to `cost_ledger`
- [x] Cost badge on every paid action; global ledger table and totals in Settings

### Verification

- [x] **227 unit/DOM tests in 21 files** (providers, catalog schema + the shipped catalog itself,
      routing/failover, both adapters, prompts, Script Writer repair loop, hook parsing, diff, ledger,
      AI panels)
- [x] **9 Playwright tests**, including the no-key path: badges read "no provider", paid buttons are
      disabled, ledger starts at zero
- [x] typecheck, lint, prettier, build all clean

## Step 5: Narration, Voice Studio, captions — **DONE (see limitations), VERIFIED**

### Engines (all behind the TTS provider interface)

- [x] **Free online**: Microsoft Edge Read Aloud via **msedge-tts 2.1.1 (MIT, maintained Oct 2026)**,
      keyless, MP3 at 24 kHz. Terms recorded in LICENSES.md (unofficial endpoint, no SLA).
- [x] **Local CPU**: **Kokoro 82M via kokoro-js / onnxruntime (Apache-2.0)**, loaded lazily so the app
      builds without it. _Not installed or benchmarked here_ — the model download was not possible.
- [x] **Cloud**: **ElevenLabs** (xi-api-key), **OpenAI** (/audio/speech, WAV), **Gemini TTS**
      (generateContent AUDIO modality, PCM wrapped to WAV). Adapters tested against documented
      request/response shapes with a fake transport; no live paid call was made.

### Voice Studio page

- [x] Audition any voice (sample returned as base64 audio and played in the window)
- [x] Speed slider per voice (clamped 0.5–2.0)
- [x] Templates: Bedtime Storyteller (0.85x), Documentary Narrator (0.95x), Energetic Shorts (1.15x)
- [x] "One storyteller" vs "Each character own voice", with **three suggested voices per character,
      best match first**, ranked by gender/age/tag cues and explaining why
- [x] Fallback voice used when a provider or voice fails mid-render
- [x] **Autosave**: every control writes through to settings.json — there is no Save button

### Rendering + captions

- [x] Per-scene audio: one file per narration/dialogue segment with its own voice, plus a
      concatenated scene WAV when the formats agree
- [x] Real durations measured from container headers (WAV header, MP3 frame walk) and written back
      to `scene_audio` (migration 004); Voice Studio lists them
- [x] **whisper.cpp** runner with word-level timestamps (tolerant JSON parser) and an **.srt** export
      grouped into readable cues
- [x] **Resumable per scene**: `narration.render` and `captions.export` are jobs with one step per
      scene and a content-hash cache key, so a restart re-renders only unfinished scenes

### Verification

- [x] **267 unit/DOM tests in 25 files** (WAV/MP3 durations, SRT grouping, whisper JSON + runner,
      TTS adapters incl. keyless Edge, voice ranking, narration service + fallback, per-scene cache
      resumability, caption job offsets, Voice Studio autosave/suggestions/audition)
- [x] **10 Playwright tests** — adds Voice Studio: template autosave survives navigation, mode switch,
      render gated on a storyboard, captions gated on audio
- [x] typecheck, lint, prettier, build clean

### Limitations (honest)

- No live TTS or caption call was possible here (no API keys, no whisper binary, model download
  blocked). Everything below the transport is exercised by tests with fakes.
- Kokoro CPU speed is unverified; the adapter and optional dependency path exist.
- whisper.cpp is not bundled; the user supplies binary and model.
- The Edge endpoint is unofficial: expect rate limits, hence the fallback voice setting.

## Step 6: Visuals in Budget mode — **DONE (see limitations), VERIFIED**

### Providers

- [x] **Pixabay** and **Pexels** stock adapters: licence name + licence URL + source page stored on
      every asset; an item without a source page is refused; both keys are free and linked up front
- [x] **OpenRouter image router** and **fal.ai** adapters (catalog-editable endpoint, model and
      per-image price). Google Imagen is retired per current docs (Gemini moved image generation to
      the Interactions API), so no Imagen adapter was invented.

### Planning

- [x] Fill-scenes plan: stock vs AI per project setting, `auto` prefers free stock
- [x] Pacing Fast/Normal/Calm = 1/2/3 scenes per picture, close-up and pan variants
- [x] A scene with its own `[IMG:]` always anchors its own picture
- [x] **Guarantee test**: no scene may be left without a picture (property check over pacing ×
      source × 0-7 scenes, plus an explicit `assertComplete` test)
- [x] Live picture count + total estimated cost before running (AI stills priced from the catalog,
      stock free)

### Rendering

- [x] Result cache keyed by a sha256 **prompt hash** (source + prompt + aspect); regenerate bypasses
      it; swap reuses the other source's cache entry
- [x] Camera moves as FFmpeg `zoompan` filters (zoom-in/out, pan left/right, drift up/down) chosen
      from scene mood; static `scale+crop` fallback
- [x] `visuals.fill` job: one step per picture group, resumable and cached
- [x] Per-scene controls: regenerate, swap source, upload image, import clip, copy prompt, open file

### Verification

- [x] **300 unit/DOM tests in 28 files** (pacing + guarantee, camera filters, prompts, estimate,
      fill service incl. cache/regenerate/fallback/upload, Pixabay + Pexels + OpenRouter + fal
      adapters, visuals panel: live count/cost, fill queue, per-scene controls, key prompt)
- [x] **10 Playwright tests** still green
- [x] typecheck, lint, prettier, build clean

### Limitations (honest)

- No live stock or image call was made (no API keys here); adapters are tested against their
  documented response shapes with a fake transport.
- OpenRouter's images endpoint path and fal's sync URL are catalog fields; both were confirmed from
  the providers' current docs, but the exact JSON of a paid response could not be observed here.
- Downloads land in `<output>/visuals/<project>/`; clip import stores the file but no timeline
  trimming yet.

## Next

- Provider layer (LLM/TTS/image) behind interfaces, with the price estimate before spend
- Projects and storyboard screens on top of the job engine
- Packager (electron-builder) and auto-update decision
