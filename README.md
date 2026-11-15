# Lowend AI Video

A desktop app (Windows first) that turns a script into a finished video for people without a strong GPU.
This repository is at **milestone 2**: the application shell, local storage, settings, encrypted API
keys and the background job engine are in place. Video generation itself comes next.

## Requirements

- **Node.js >= 22.5** (the app uses the built-in `node:sqlite`; Node 24+ recommended)
- **npm 10+**
- Windows 10/11 for the desktop build (macOS/Linux should work but are untested)

## Quick start

**Windows, no terminal:** double-click **`run.bat`**. It checks Node.js, installs dependencies on the
first run, builds, and opens the app. Add `--fast` to skip the build (the file accepts arguments if you
launch it from a shell), or `--check` to verify the setup without opening a window.

From a terminal:

```bash
npm install          # installs deps; the Electron binary lives in node_modules/electron/dist
npm run dev          # Vite + Electron with hot reload
```

Production build and the desktop app:

```bash
npm run build        # typecheck + bundle main/preload/worker + renderer
npm start            # launch Electron against the built files
```

Quality gates:

```bash
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint (flat config)
npm run format:check # Prettier
npm test             # Vitest unit + DOM tests
npm run test:worker  # runs the bundled worker process against a temp DB (no Electron needed)
npm run test:e2e     # build, then Playwright drives the real Electron app
npm run verify       # typecheck + lint + unit tests + build
```

## Screens

Captured from the running app (`docs/screenshots/`):

|                            |                                                    |
| -------------------------- | -------------------------------------------------- |
| Shell + Create tab         | `01-new-video-dark.png`, `08-create-script.png`    |
| Storyboard scene cards     | `09-storyboard.png`                                |
| Job engine demo running    | `02-setup-demo-running.png`                        |
| Job engine demo complete   | `03-setup-demo-done.png`                           |
| Settings + API keys (dark) | `04-settings-dark.png`, `05-api-keys.png`          |
| Light theme                | `06-settings-light.png`, `07-how-to-use-light.png` |
| AI tools + cost badge      | `10-ai-tools.png`                                  |
| Cost ledger                | `11-cost-ledger.png`                               |
| Voice Studio               | `12-voice-studio.png`                              |
| Visuals / pacing panel     | `13-visuals.png`                                   |

## Script format (own DSL)

One construct per line. The parser never throws, whatever is pasted in.

| Line                                          | Meaning                                                       |
| --------------------------------------------- | ------------------------------------------------------------- |
| `[TITLE: ...]`                                | Video title (first one wins)                                  |
| `[THUMBNAIL: ...]`                            | Thumbnail text                                                |
| `[CAST: Name = description]`                  | A character; the description is what keeps visuals consistent |
| `[PLACE: Name = description]`                 | A place                                                       |
| `# Chapter title`                             | Chapter heading for the scenes that follow                    |
| `[IMG: visual, may mention @Name and @Place]` | Starts a new scene and carries its image prompt               |
| plain text                                    | Narration (spoken by the narrator)                            |
| `@Name: spoken line`                          | Dialogue by a cast member (`:` or `：`)                       |

**Scene splitting.** Every `[IMG:]` opens a scene; a `# Chapter` closes the current scene; narration
before the first `[IMG:]` becomes an implicit scene with an empty prompt; blank lines never split.

**Derived fields.** `placeId` is the first `@Place` mentioned in the prompt or narration, inherited from
the previous scene when none is mentioned. `characterIds` unions cast mentions and dialogue speakers.
`estDurationSec` = spoken words ÷ 150 wpm.

**Diagnostics** are line-numbered (`{ line, severity, code, message, detail, fixes }`). The **Script
Doctor** adds semantic checks — missing cast/place descriptions, unknown `@names` (with a Levenshtein
"did you mean" fix), scenes over 25 s (with a split fix), empty scenes, missing `[IMG:]` — and every
safe fix is an atomic list of line edits, so it can be applied with one click and never touches other
lines.

**Copy AI prompt** builds an English prompt (format spec + worked example) in a **Single** variant or a
**Season** variant that asks for a cast bible block first and then the episode script. A test asserts
that the prompt's own examples pass the Doctor with zero diagnostics.

All of it lives in `src/core/script` (pure TypeScript, no Electron/DOM) and is exercised by `tests/core`.

## Providers, pricing and the cost ledger

Every capability is a provider interface. A request is typed, an adapter turns it into one vendor's
wire call, and the router owns the policy. Nothing about a model, a price or an endpoint is hard-coded
in TypeScript: it all comes from the editable catalog.

| Kind                                             | Request                                      | Real adapter today                                                     |
| ------------------------------------------------ | -------------------------------------------- | ---------------------------------------------------------------------- |
| `llm`                                            | messages, temperature, max output, JSON mode | **OpenRouter** (Responses API) and **Google Gemini** (generateContent) |
| `image`, `video`, `tts`, `music`, `sfx`, `stock` | prompt/seconds/characters/clips              | interfaces + catalog entries; adapters land next                       |

**Catalog.** `resources/catalog.json` holds providers (base URL, protocol id, auth style, timeout) and
offerings (`provider`, `model`, `pricing`, capabilities, enabled). A copy at
`<userData>/catalog.json` overrides the bundled one, so prices and model ids can be edited without a
rebuild. A broken edit is reported in the log and the bundled catalog is used instead.

**Costs.** `estimateCost(offering, request)` prices a call before it happens (LLM: ~characters/4 tokens,
worst-case output capped at `maxOutputTokens`; media: per image/second/1k characters/clip, with an
optional minimum). `costFromUsage(offering, usage)` prices what the provider actually reported.

**Retry and failover.** The router tries offerings in catalog order: up to `maxAttempts` per provider
for transient failures (`rate_limit`, `server`, `timeout`, `network`) with exponential backoff, then
moves to the next enabled provider that has a key. Auth, quota, bad-request and content-policy failures
are never retried. A user cancellation stops everything.

**Errors** are normalised to `auth | quota | rate_limit | bad_request | timeout | network | server |
content_policy | unsupported | canceled | config | unknown`, so policy never reads vendor text.

**Ledger.** Every attempt — success or failure — writes a `cost_ledger` row with `project_id`, action,
provider, model, the estimate the user saw, the actual charge and the error code. The Settings page shows
the global table and totals, and every paid button carries a cost badge computed by the same
`CostEstimator` the service uses.

## AI features

- **Script Writer** — topic, minutes, tone and "real facts vs fiction" produce a full DSL script. If the
  Script Doctor rejects it (unknown `@names`, malformed tags, a scene over 25 s, no title, no scenes),
  the writer asks once for a repair and re-validates; both calls are billed and the result says what
  happened.
- **Hook Doctor** — scores the opening 0–100, lists why it does or does not stop a scroll, and returns
  2–3 alternative opening lines (strict JSON, parsed defensively).
- **Improve Script** — rewrites the script with optional instructions and shows a line diff. Nothing is
  applied until the user clicks **Apply changes**.

All three require an API key (Settings → API keys) and show a cost badge; with no usable provider the
action is disabled and says why.

## Visuals (Budget mode)

Every scene ends up with a picture, and a picture can cover one to three scenes.

- **Stock first** — **Pixabay** and **Pexels** free APIs. Both keys are free; the app asks for them
  up front with a link on the API Keys page. The licence name, licence URL and the item's source page
  are stored on every asset, and an item without a source page is rejected rather than used.
- **AI stills** — **OpenRouter's image router** (catalog path, default `/images/generations`) and
  **fal.ai** (`POST {baseUrl}/{model}`, `Authorization: Key …`). Google's Imagen is retired in the
  current docs (Gemini image generation moved to the Interactions API), so it is not offered; the
  catalog can add any provider later because price, model and endpoint are all data.
- **Fill scenes** — for each picture group the plan picks stock or an AI still from the project
  setting (`auto` prefers free stock). Results are cached by a **prompt hash**, so re-runs are free.
- **Camera moves** — stills get motion from FFmpeg `zoompan` filters (zoom-in/out, pan left/right,
  drift up/down) chosen from the scene mood. A static fallback uses `scale+crop`.
- **Pacing** — Fast: one picture per scene. Normal: one per two scenes, the second a close-up.
  Calm: one per three scenes (close-up + pan). A scene with its own `[IMG:]` always anchors its own
  picture. Picture count and the estimated total cost update live, and the fill is a resumable job
  with one step per picture.
- **Per-picture controls** — regenerate (bypasses the cache), swap stock ↔ AI, upload your own
  image, import a clip generated elsewhere, copy a ready prompt, or open the file.

## Narration and captions

Three kinds of TTS engine sit behind the same provider interface:

| Engine                               | Key  | Notes                                                                                                                                  |
| ------------------------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Edge Read Aloud** ("free online")  | none | `msedge-tts` (MIT, maintained). Unofficial Microsoft endpoint — no SLA, so a fallback voice is used if it fails. Terms in LICENSES.md. |
| **Kokoro 82M** (local CPU)           | none | Lazy `kokoro-js` + onnxruntime (Apache-2.0). Install with `npm install kokoro-js` and enable the offering in the catalog.              |
| **ElevenLabs / OpenAI / Gemini TTS** | yes  | Cloud adapters; voice ids and prices come from `resources/catalog.json`.                                                               |

**Voice Studio** (`voice` in the sidebar) auditions voices, sets speed, applies templates (Bedtime
Storyteller, Documentary Narrator, Energetic Shorts), and chooses between **one storyteller** and
**each character own voice** — three ranked suggestions per character, best first. Every control
autosaves; there is no Save button.

**Rendering** is a job with **one step per scene**: each line is synthesized with its own voice, written
to `<output>/narration/<project>/`, measured from the WAV/MP3 header, and stored in `scene_audio`. When
every segment is WAV they are also concatenated into `scene-NN.wav`. Because steps are cached by content
hash, killing the app mid-render and reopening it re-renders only unfinished scenes.

**Captions** run as a second job: whisper.cpp transcribes each scene file to word-level timestamps, and
a final step merges them with scene offsets into one `.srt`. Point Settings → Voice Studio at a
whisper.cpp binary and a ggml model (neither is bundled).

## Process architecture

```
┌──────────────────────────── Electron main ────────────────────────────┐
│ window lifecycle · IPC handlers · settings.json · safeStorage keys    │
│ owns a SQLite connection for UI reads · supervises the worker         │
└───────────────┬───────────────────────────────────────┬───────────────┘
                │ contextBridge (preload.cjs)           │ child_process.fork
                │ narrow, typed window.lowend API        │ ELECTRON_RUN_AS_NODE=1
┌───────────────▼──────────────┐              ┌──────────▼──────────────────┐
│ Renderer (React + Tailwind)  │◄─ events ────│ Job worker (separate OS     │
│ no Node, no keys, no DB      │   over IPC   │ process): queue + engine    │
└──────────────────────────────┘              └──────────┬──────────────────┘
                                                         │ only writer
                                              ┌──────────▼──────────────────┐
                                              │ SQLite (WAL)  userData/data │
                                              └─────────────────────────────┘
```

| Layer    | Location                        | Rules                                                              |
| -------- | ------------------------------- | ------------------------------------------------------------------ |
| Main     | `electron/main.ts`              | Electron APIs only here. Never renders UI logic.                   |
| Preload  | `electron/preload.ts`           | Exposes exactly `window.lowend`; context-isolated, sandboxed.      |
| Worker   | `electron/worker/job-worker.ts` | Runs the job engine. Only process that writes job tables.          |
| Core     | `src/core/**`                   | Pure TypeScript (DB, jobs, settings, script DSL). No Electron/DOM. |
| Renderer | `src/renderer/**`               | React + Tailwind. Talks to main only through the bridge.           |
| Shared   | `src/shared/**`                 | Type-only IPC contracts.                                           |

## Job engine

Jobs are persistent rows in SQLite; a job is an ordered list of steps.

- **Statuses**: `queued`, `running`, `paused`, `failed`, `done`. A user cancellation is the terminal
  `failed` state with `error_kind = 'cancelled'`, so the status set stays the five documented values.
- **Queue**: `JobStore.claimNext()` takes the oldest queued job inside `BEGIN IMMEDIATE`, so a job is
  claimed exactly once.
- **Steps**: each step is `{ key, title, cacheKey?, run(ctx) }`. `ctx.signal` aborts on pause, cancel or
  app shutdown; `ctx.sleep(ms)` honours it.
- **Retries**: a failing step is retried up to the job's `max_attempts` (default 3) with exponential
  backoff (`base × 2^(attempt-1)`, capped at 30 s). Exhausting the budget fails the job.
- **Pause / resume**: pause sets a flag; a poller aborts the in-flight step, which returns to
  `pending`. Resume puts the job back in the queue and it continues at the same step.
- **Cancel**: aborts the in-flight step and finishes the job as `failed / cancelled`.
- **Heartbeats**: while a job runs the worker writes `heartbeat_at` every second and emits heartbeat
  events; the UI can show liveness.
- **Progress events**: every transition emits a full `JobInfo` snapshot from the worker,
  through main, to the renderer (`jobs:event`).
- **Result cache**: each step's `cacheKey` is hashed with sha256 and stored in `step_cache`. A step
  whose hash is already present is marked `done (cached)` without running its body — across retries,
  restarts and brand-new runs of the same job.
- **Crash recovery**: a job still marked `running` at worker boot was orphaned by a kill. `recover()`
  requeues it, resets the half-finished step to `pending` (keeping its attempt count) and increments
  `recovered_count`. Finished steps and the cache are untouched, so no work is repeated.

### Demo job

`demo.ten-steps` (Setup page) runs ten one-second steps. It exists to prove progress, pause, resume,
cancellation, caching ("Run again (cache test)") and kill-and-recover:

1. Setup → **Start demo job**; progress advances one step per second.
2. **Pause** mid-run; the in-flight step is aborted and the job sits at `paused`.
3. **Resume**; it continues from that step.
4. Kill the app (Task Manager) mid-run and reopen it. The job is recovered and finishes.
5. **Run again (cache test)** reuses the same salt, so all ten steps are served from the cache and the
   job finishes almost instantly with every step marked `cached`.

## Storage

Everything lives under `app.getPath('userData')` (override for tests with `LOWEND_USER_DATA_DIR`):

| File             | Purpose                                               |
| ---------------- | ----------------------------------------------------- |
| `data/lowend.db` | SQLite (WAL) — projects and the job queue             |
| `settings.json`  | theme, language, output folder, last page             |
| `secrets.json`   | **ciphertext only** API keys + masked hints           |
| `logs/app.log`   | JSONL log, every line passed through secret redaction |

### Migrations

`src/core/db/migrations/*.ts` export ordered `Migration` objects (`version`, `name`, `up(db)`).
`migrate()` records applied versions in `schema_migrations`, runs each pending migration inside a
transaction, and is idempotent — both main and the worker call it at boot. A failing migration rolls
back and is not recorded.

## Secrets

API keys are encrypted with Electron `safeStorage` (DPAPI on Windows). Only the ciphertext and a
`••••1234` hint are written to disk. If the OS cannot encrypt, saving is refused rather than falling
back to plaintext. The renderer never receives a key; "Test connection" is a stub that verifies the
key is stored and decryptable, and is clearly labelled as such in the UI.

## Layout

```
electron/            main, preload, worker, worker host, settings/secrets/logging
src/core/db          SQLite wrapper + migration runner + migrations
src/core/jobs        store, engine, definitions, content hashing
src/core/settings    settings schema + provider list
src/core/logging     redaction + key masking
src/core/script      step-1 script DSL parser, doctor, scene ops (kept, tested)
src/renderer         React shell: sidebar, six pages, settings, API keys, demo
src/shared           IPC contracts shared by every process
tests/core           engine, store, migrations, settings, script
tests/electron       secret store + settings store
tests/ui             React Testing Library
tests/e2e            Playwright against the real Electron binary
scripts              esbuild bundling + dev runner
```

## License

The application code is **MIT licensed** — see [LICENSE](LICENSE). Third-party libraries, models,
assets and cloud services are listed with their own terms in [docs/LICENSES.md](docs/LICENSES.md);
several of those (stock licences, model weights, provider terms) need your own review before
commercial use.

## Known limitations

- Provider connections are stubs: no network call is made and no provider SDK is wired yet.
- Only English ships; add `src/renderer/i18n/<code>.json` and register it in `tables`.
- No packaging/installer yet (`electron-builder` is a later decision).
- The job engine is single-worker; concurrency is 1 by design.
