# Lowend AI Video

A desktop app (Windows first) that turns a script into a finished video for people without a strong GPU.
This repository is at **milestone 8**: the application shell, local storage, settings, encrypted API
keys, the background job engine, script writer, narration, stock/AI visuals, the Character Studio
(character + place reference sheets), the MP4 render pipeline ("Build everything"), shot direction,
scene-level editing, seasons, rhyme/doodle/trailer formats, music planning and the overnight batch
queue are in place.

## Data folders

All writable state lives under Electron's `userData` folder (never beside the installed program files):
`data/` (SQLite, settings, encrypted secrets), `logs/`, `cache/`, `models/`, `tools/`, `engines/`,
`projects/` and `runtime/`. Older top-level state files are moved into `data/` on first start. The
Setup page shows every resolved path.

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

## Characters, places and consistency

**Character Studio** (`Characters` in the sidebar) turns each `[CAST:]` into a profile:

1. optionally attach a photo,
2. generate **4 portrait candidates**, pick one,
3. generate a **character sheet** — faces (neutral / happy / sad / intense) and body views (front / side /
   back) — each stored as its own asset.

**Places** get a **scene sheet** with three angles (indoor/outdoor is inferred from the description and
shown as a tag). Profiles can be **promoted to a season** or copied to the **user library**; promotion
copies the profile and all its assets and leaves the project copy untouched.

**Scene pictures use the sheets.** When a scene mentions characters or places, their sheets are sent as
reference images to a model whose catalog entry has `capabilities.reference`. If the chosen model lacks
it, the scene is generated text-only and the reason is recorded as a warning — never silently. The
contact sheet view shows every finished scene picture side by side for consistency checks.

**Per-asset provenance.** Every portrait, face, view, angle and scene picture stores its own provider and
model, so regenerating one picture never changes another.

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

## Build everything (MP4)

One button on the storyboard turns the work above into a finished file. It is a job, so it pauses,
resumes after a restart and re-runs cached steps for free.

- **Steps** — one per scene for narration, one per planned picture, a `timeline` step that reads the
  real measured durations from the database, and a final `render` step. A preview is the same pipeline
  limited to the first three scenes.
- **FFmpeg resolution** — Settings → Rendering path, `LOWEND_FFMPEG`, `resources/ffmpeg/` next to the
  app, the repo's `resources/ffmpeg/`, then `PATH`. Nothing is bundled; when no binary is found the
  panel says exactly where it looked and the buttons stay disabled.
- **Encoder** — `ffmpeg -encoders` is probed once and the best of `h264_nvenc`, `h264_qsv`,
  `h264_amf`, `h264_videotoolbox`, `libx264` is used, always with `libx264` as the fallback. The panel
  shows the encoder and whether it is hardware or CPU.
- **The timeline is data** — `src/shared/timeline.ts` is a plain JSON description (pictures, voice,
  music, sfx, words) with no FFmpeg terms in it. The compiler turns it into one command, so the
  renderer can be tested without spawning anything.
- **Look** — 16:9 (1920×1080) or 9:16 (1080×1920), frame rate from settings, `xfade` crossfades
  (offsets accumulate from the measured clip lengths so they cannot drift), `zoompan` motion on stills
  only, and burned-in captions from the word timestamps (`subtitles` filter, styled).
- **Audio** — every bus is resampled to 48 kHz stereo, delayed to its scene offset, gain-adjusted,
  mixed with `amix` (no normalisation), the music is ducked under the voice with `sidechaincompress`,
  and the whole mix is padded/trimmed to the video length and normalised with `loudnorm` (I=-16 LUFS).
- **Output** — `<output>/<project>/final/video.mp4` plus `captions.srt` (preview goes to `preview/`).
  Progress is streamed from `-progress pipe:1` with a learned ETA (live speed first, then the median
  throughput in `render_stats` for the same size), and each finished render is recorded in `renders`.
  **Open output folder** reveals the file.
- **Subtitles without path escaping** — the `subtitles` filter only receives `captions.srt` and FFmpeg
  runs with its working directory set to the output folder, which avoids Windows drive-letter and
  backslash escaping bugs entirely.

## Shots, seasons, formats, music and batch

- **Shots** — the Shot Builder offers presets (epic wide, drama close-up, documentary 35 mm) and a
  manual size/angle/lens/light/motion picker. Manual and preset shots are locks; the Auto Director
  fills the rest from the script and never overwrites them. With no model key it falls back to
  deterministic rules so every scene still gets a shot. Shot motion maps to the visual camera moves.
- **Scene editing** — the build tab edits scene text and per-scene image/voice/duration overrides
  independently. Edits made while a build runs are queued durably and applied afterwards.
- **Seasons** — seasons keep a cast list across episodes. A new episode injects missing `[CAST:]`
  lines and can add newly declared characters once; detection and cast preview happen before saving.
- **Formats** — rhyme (one picture per 1/2/4 lyric lines, karaoke timings), doodle explainer (beats,
  text cards, hard cuts) and trailer (hook/highlights/title/end, 16:9 or 9:16) planners all produce
  ordinary storyboard scenes, so the pipeline needs no special cases. AI writers fill in lyrics or an
  explainer script from a topic, and a rhyme's music style, singer voice and karaoke choice travel with
  its plan into the build.
- **Music and SFX** — a local manifest/library with licence sidecars; automatic mood per chapter and
  concrete sounds per scene; saved plans are resolved into scene-anchored beds and effects by the
  render job. Unverified discovered files are never auto-picked.
- **Batch** — import a txt/CSV/JSON list, set a hard USD cap and a run window, then queue the items
  as cached job steps. The plan shown before starting is the same estimate the runner uses, and an
  item that would cross the cap is skipped, never started.

## Look (style, colour, captions, watermark)

The **Look** tab styles the video. Everything it sets is burned into the final MP4, widescreen and
Shorts alike, and the storyboard build renders exactly what the panel previewed.

- **Style presets** — cinematic, storybook, noir, pastel, documentary, retro. A preset writes its
  visual language into every scene prompt and sets the matching grade, effects and captions. Each
  preset ships with **ten sample prompts** and only appears when an automated gate passes: the subject
  survives the prompt rewrite, the result is deterministic and idempotent, the style language is
  present, the grade filter compiles and the caption file is valid.
- **My styles** — a name, a description, optional prompt language and up to six reference images.
  Saved in `my_styles`, with the images copied into the output folder so a moved original cannot break
  the style. Reference images travel with scene prompts; picking a style applies its grade, effects,
  captions and watermark in one click.
- **Colour** — off, automatic by video type (sleep, story, horror, Shorts, kids, documentary), custom
  knobs (brightness, contrast, saturation, warmth, tint) or **match a reference frame**: the frame is
  averaged to one swatch and the grade shifts at most half way towards it.
- **Film effects** — grain (fixed seed, so a re-render is identical), vignette and letterbox (a real
  scale-and-pad, with even dimensions for H.264).
- **Captions** — eight styles (karaoke with per-word timing, pill, boxed, bold pop, cinematic, minimal,
  neon, outline) with font, size, position, four colours, background opacity, outline width, uppercase
  and words per line. They are burned from a generated `captions.ass`; `captions.srt` is still written
  as a sidecar for uploading.
- **Watermark** — text or logo, nine positions, size, opacity and edge distance. It is drawn last, so
  the grade and grain never touch it.
- **Fonts** — resolved to real files and copied to `<output>/fonts/`, so libass and drawtext get a
  relative path and no Windows drive letter ever reaches the filter graph. A font that cannot be found
  falls back to the system default with a warning instead of failing the render.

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
back to plaintext. The renderer never receives a key; "Test connection" verifies the key is stored and
decryptable, and is clearly labelled as such in the UI.

## Layout

```
electron/            main, preload, worker, worker host, settings/secrets/logging
src/core/db          SQLite wrapper + migration runner + migrations
src/core/jobs        store, engine, definitions, content hashing
src/core/settings    settings schema + provider list
src/core/logging     redaction + key masking
src/core/script      step-1 script DSL parser, doctor, scene ops (kept, tested)
src/core/visuals     picture planning, prompts, cameras, fill service, cache
src/core/characters  character + place profiles, reference sheets, studio jobs
src/core/render      timeline builder, FFmpeg compiler, encoder probe, render job + stats
src/renderer         React shell: sidebar (nine pages), settings, API keys, demo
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

- Provider connections are live for script writing, narration, stock search and AI stills; the whole
  stack is exercised with fake transports in tests, so no paid call is made by CI.
- Only English ships; add `src/renderer/i18n/<code>.json` and register it in `tables`.
- No packaging/installer yet (`electron-builder` is a later decision).
- The job engine is single-worker; concurrency is 1 by design.
- **FFmpeg is not bundled.** Real MP4 output needs a static build (Settings → Rendering, `LOWEND_FFMPEG`
  or PATH). The render path is covered by tests with a fake binary, so a real encode and the
  hardware-encoder probe could not be verified on a machine without FFmpeg.
- The Look preset gate is a compile-level check (prompt, filters, caption file), not a judgement of how
  a model renders the picture; that still needs a real provider run.
- Look settings are stored in `settings.json` (shared) plus the durable `my_styles` table, not per
  project, because `projectId` is still generated per renderer session.
- The batch runner is one item at a time; the run window is checked before each item, not by waking the
  app at the start time.
- Cloud music/singer providers and the rhyme music/singer/karaoke settings are planned but not wired yet.
