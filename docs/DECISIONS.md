# Decisions

Format: ID, decision, why, status. Exact versions are pinned when the dependency is added, after reading its official docs. Nothing is pinned yet.

## D1. Electron for the desktop shell

**Why:** Windows first, Mac later, with one codebase. The team writes TypeScript. Electron gives mature FFmpeg child-process handling, secure-storage APIs, and packaging for both OSes. The cost is app size, which is acceptable because the heavy work is cloud AI and FFmpeg.
**Status:** Accepted.

## D2. React + TypeScript renderer

**Why:** Per-scene editing needs a rich interactive UI. TypeScript catches IPC and data-shape errors early.
**Status:** Accepted.

## D3. Separate background worker process for long jobs

**Why:** Keeps the UI responsive and removes any UI timeout on long builds. A crash in a job does not take down the window. Jobs can be paused, resumed, and cancelled.
**Status:** Accepted. Mechanism (child process vs utility process) to be chosen from the official Electron docs at build time.

## D4. SQLite for local data

**Why:** Single-file, no server, transactional. It suits resumable job state, asset records, and cost tracking. Library choice is open (see D9).
**Status:** Accepted.

## D5. FFmpeg for all rendering

**Why:** Works without a GPU, is scriptable, and is proven for slideshow-with-camera-move video, audio mixing, and captions. Licensing must be checked for the chosen build (see LICENSES.md).
**Status:** Accepted.

## D6. Provider interfaces over direct vendor calls

**Why:** Users bring their own keys, so vendors will vary. Interfaces let us add or swap providers, record provider/model per asset, and produce price estimates in one place.
**Status:** Accepted.

## D7. Cloud AI via user-supplied API keys

**Why:** Users without a strong GPU cannot run models locally, and we avoid running a paid backend. Keys are stored in OS secure storage.
**Status:** Accepted.

## D8. i18n from day one

**Why:** Retrofitting translation is expensive. All UI strings go in locale files from the first screen.
**Status:** Accepted. Library to be chosen.

## D10. Script DSL is line-based and parsed by our own parser (Step 1)

**Why:** Users paste scripts from ChatGPT/Claude, so the format must be forgiving and the parser must never throw. One construct per line keeps errors line-numbered and fixable. Every `[IMG:]` starts a scene; a `# Chapter` closes the current scene; narration before the first `[IMG:]` is an implicit scene with no image prompt. Scene place is the first `@Place` mentioned, inherited from the previous scene when none is mentioned. Duration = words / 150 wpm.
**Known limits:** within one scene, dialogue order relative to narration is not kept; word counting splits on whitespace (poor for CJK); narration that starts with `[`, `#` or `@` is read as a tag/chapter/dialogue.
**Status:** Accepted.

## D11. Parser and Doctor live in `src/core/script` with no Electron/DOM imports

**Why:** The worker process and tests can use it unchanged. The parser returns syntax diagnostics; the Doctor adds semantic diagnostics and fixes. A fix is a list of line edits, so fixes are previewable and testable.
**Status:** Accepted.

## D12. Doctor fixes carry a stable `id` + `params`; the UI translates them

**Why:** Keeps user-facing text in i18n files. The English `label` in core is only a fallback for tests and logs.
**Status:** Accepted.

## D13. Own tiny i18n (`t(key, params)`, flat JSON per language), no library yet

**Why:** I could not read a library's official docs in this session, and the need is small. Replace later if plural/date formatting is needed.
**Status:** Accepted, decided on the owner's behalf.

## D14. Tooling for Step 1: npm, Vite, Vitest, jsdom, Testing Library, plain-JS Electron main

**Why:** Smallest set that runs the renderer and the tests. `electron/main.cjs` is plain CommonJS using only `app` and `BrowserWindow`. A bundler/packager for Electron is not chosen yet.
**Versions:** the ranges in `package.json` are conservative versions I know to exist and work together (React 18.3.1, Vite 5, Vitest 2, Electron 33, TypeScript 5.6). I could NOT query the registry in this session, so they are UNVERIFIED as "latest". `npm install` creates `package-lock.json`, which pins the exact versions. Commit the lockfile.
**Status:** Accepted, decided on the owner's behalf.

## D15. AI prompt text is English by design

**Why:** It is content sent to an external chatbot, not UI copy. The prompt is built in `src/core/script/aiPrompt.ts`, and a test checks that its own examples pass the Doctor with zero diagnostics.
**Status:** Accepted.

## D9. Open choices (to decide with the owner)

- SQLite library
- Build tooling and test framework
- i18n library
- Default providers per capability (not named until docs are read and licenses checked)
- Packaging and auto-update approach

## Step 2 decisions (scaffold, storage, job engine)

## D16. Built-in `node:sqlite` instead of a native module

**Why:** Node 22.5+ ships SQLite in core, and Electron 45 embeds Node 24.22. That removes `better-sqlite3`-style native compilation and `electron-rebuild` from the build entirely — the same code runs in the worker process, the main process and Vitest. `DatabaseSync` is synchronous, which keeps the queue transactions simple.
**Trade-off:** requires Node >= 22.5 at build/test time. Documented in README and `package.json#engines`.
**Status:** Accepted.

## D17. Job engine in a forked child process, not a utility process or worker_threads

**Why:** `child_process.fork` with `ELECTRON_RUN_AS_NODE=1` is a genuine separate OS process using the same Electron binary. A crashed or killed job cannot take the UI down, and it is the same API Playwright can drive. Utility process is the alternative if we need Electron APIs inside jobs later; `worker_threads` would share the main process lifetime.
**Status:** Accepted.

## D18. Only the worker writes the job tables

**Why:** One writer removes cross-process locking concerns; the main process opens the same file for UI reads (`busy_timeout` 5 s, WAL). A read-only connection was rejected because SQLite WAL read-only access needs a writable `-shm` file.
**Status:** Accepted.

## D19. Five statuses; cancellation is `failed` + `error_kind='cancelled'`

**Why:** The brief fixes the status set (queued/running/paused/failed/done). Adding a sixth status would leak into every query and the IPC contract. `error_kind` keeps the reason (cancelled, recovered, step-failed, unknown-job) without changing the state machine. The UI shows "Cancelled" from the error kind.
**Status:** Accepted.

## D20. Per-step cache key = sha256(jobKind, stepKey, step-provided content)

**Why:** Steps declare the content that defines their input (`cacheKey`), and the engine hashes it. The cache lives in SQLite, so it survives restarts; a step that already produced a result is never executed again, even in a brand-new job. The demo's "Run again (cache test)" proves it.
**Status:** Accepted.

## D21. Secrets: safeStorage only, no plaintext fallback

**Why:** The brief forbids plaintext keys. If `safeStorage.isEncryptionAvailable()` is false, saving is refused and the UI explains why, rather than degrading silently. Only ciphertext plus a last-four hint is written; the renderer never receives a key; every log line passes through redaction (pattern-based plus the literal key just saved).
**Status:** Accepted.

## D22. Tooling: Vite 7 + Tailwind 4 + ESLint 9 flat + Vitest 3 + Playwright `_electron`, esbuild for main/preload/worker

**Why:** One bundler config for the renderer (Vite), one tiny script for the three Node-side entry points (esbuild, dependency-free output). Playwright's Electron support needs no browser download, which matters on a throttled network. Versions are pinned in `package-lock.json`.
**Status:** Accepted.

## Step 4 decisions (providers, AI, costs)

## D23. Catalog-first: models, prices, endpoints and auth live in JSON

**Why:** the brief forbids hard-coded models/prices, and prices change monthly. `resources/catalog.json`
is the single source; a user copy in userData overrides it and a broken edit falls back to the bundled
file with logged issues. An adapter is selected by the catalog's `api` id, so a new model needs no code.

## D24. One router owns retry + failover; adapters stay dumb

**Why:** policy in one place means every capability behaves the same. Adapters map a request to a wire
call and normalise errors; the router decides attempts, backoff, timeouts and the next provider. The
router also reports every attempt, which is what makes the ledger exact.

## D25. Cost is estimated from the same request object that is sent

**Why:** an estimate that drifts from the call is worse than none. `buildXRequest()` is used by both the
estimator and the service, and `costFromUsage` prices the provider-reported usage afterwards. Badges
show the worst-case (output capped at maxOutputTokens), so the actual is normally lower.

## D26. Ledger records attempts, not just successes

**Why:** a failed call that burned tokens still costs money and a retry loop must be visible. Each
attempt is a row with estimate, actual, status and error code; totals sum actuals so failures show up.

## D27. Secrets stay in main; the router receives a key callback

**Why:** `safeStorage` lives in the main process. The renderer never sees a key, and the router is given
`apiKeyFor(provider)` so the pure core has no dependency on Electron.

## D28. No vendor SDKs

**Why:** both LLM providers are plain `fetch` calls (global fetch in Node 24), which keeps the bundle
small, avoids new dependencies and makes adapters trivially testable with a fake fetch.

## Step 5 decisions (narration, captions)

## D29. Adapter id can live on the offering, not only on the provider

**Why:** one provider and one key can serve several capabilities (Gemini does LLM _and_ TTS with
different endpoints). An offering may override `api`, so the catalog stays one file and the key store
stays one entry per vendor.

## D30. Free/local engines are injected synthesizers

**Why:** Edge and Kokoro need no key but do need a socket or a heavy optional package. Both sit
behind a 3-method `SpeechSynth` interface, so tests inject a fake, the worker injects the real thing,
and the app still builds when kokoro-js is absent (the adapter returns a setup error).

## D31. API keys reach the worker through memory only

**Why:** jobs run in the worker, but safeStorage lives in main. Main pushes a key map over the IPC
channel at boot and after every key change; the worker keeps it in a closure. Keys never enter the
database or a job parameter, so persisted job params stay safe.

## D32. Durations come from the audio container, not from ffprobe

**Why:** ffprobe is another external binary. WAV headers are exact and an MP3 frame walk is accurate
enough; when a header cannot be parsed the service falls back to a word-count estimate and logs it.

## D33. Narration and captions are separate jobs, one step per scene

**Why:** the brief requires per-scene resumability and the engine already caches steps by content
hash. Separate jobs mean a missing whisper binary fails only the caption export, never the audio.

## Step 6 decisions (visuals, budget mode)

## D35. A picture is planned per _group_, not per scene

**Why:** pacing is a cost lever. The planner returns groups (1-3 scenes) plus a `sceneMap` that
every scene must appear in; `assertComplete` refuses to finish a fill that would leave a scene
without a picture. A scene with its own `[IMG:]` always anchors its own group, so a user's explicit
prompt is never merged away.

## D36. Stock and AI are different provider kinds, so the service does the fallback

**Why:** router failover only walks offerings of one kind. Stock and AI stills are different kinds,
so `fillGroup` catches a stock failure in `auto` mode and retries as an AI still (and vice versa).
An explicit `stock`/`ai` choice surfaces the error instead of silently spending money.

## D37. Cache key = sha256(source + prompt + aspect)

**Why:** re-running a fill or regenerating after a crash must be free, while switching source must
produce a different picture. Regenerate deliberately bypasses the cache; swap looks up the other
source's entry. Provenance (licence, source URL) is cached with the file.

## D38. Camera moves are FFmpeg filter strings, chosen by mood

**Why:** stills need motion to sit next to footage, and `zoompan` needs no extra binary. Mood words
map to a deterministic move, with the shot variant as the fallback signal, so the same script
always produces the same camera plan.

## D39. OpenRouter image path and fal URL are catalog fields

**Why:** both providers change endpoints and model ids. The catalog carries `endpoint` per offering
and the price per image, so a new model is a JSON edit — and the picker shows that price directly.

## Step 7 decisions (character studio, references)

## D40. Profiles are separate from assets

**Why:** a character exists even before it has pictures, and its writing changes while pictures stay.
`entity_profiles` holds name/description/scope; `entity_assets` holds one row per picture with its own
provider/model. `upsertProfile` only rewrites the description.

## D41. Reference support is a catalog capability, not a guess

**Why:** providers disagree about reference/edit input. The catalog flag `capabilities.reference`
decides whether sheets are attached, so an unsupported model degrades to text-only with a visible
warning instead of a failed call or a silent wrong request.

## D42. Promotion copies, it does not move

**Why:** a season or library copy must not break the project the user is working in. The unique index
is (project, type, name, scope, season), so the copy can coexist with the original.

## D43. Thumbnails come from Electron, not a new dependency

**Why:** the studio needs previews; `nativeImage.createThumbnailFromPath` is built in, keeps heavy
full-size images out of IPC, and needs no image library.

## D44. Scene references are resolved at generation time

**Why:** the user may fix a sheet after planning. The visuals job asks the studio for the current
sheets per scene, so a refreshed face is used by the next render without replanning.

## D45. Reference-capable offerings are promoted, not required

**Why:** the catalog order is price-ordered, so a cheap text-only still sits ahead of a
reference-capable model. Asking only the first offering meant character/place sheets were silently
dropped. `RunOptions.preferReference` (and the same flag on `estimate`) sorts reference-capable
offerings first, while the failure path still warns and falls back to text-only when nothing can take
references.

## D46. Reference warnings live on the asset row

**Why:** generation happens in the worker, but the warning is only useful in the UI. Storing them as a
JSON column on `visual_assets` (migration 008) keeps the visuals panel honest after a restart without
adding an events table.

## D47. Character jobs take a per-enqueue nonce

**Why:** the step cache keys on content. Without a nonce, "New portraits" with an unchanged
description returned four cached pictures and looked broken. The job id is now part of the cache key,
so a fresh enqueue always generates while a crash/restart resume still reuses finished steps.

## D48. Regeneration rebuilds the original references

**Why:** a regenerated face or place angle without its sheet drifts off-model. `referencesForAsset`
derives the same reference set the first generation used (photo, chosen portrait, sibling place
angle), so a single-asset regenerate stays consistent with the rest of the sheet.

## Step 8 decisions (timeline, MP4 rendering)

## D49. The timeline is plain JSON, the compiler is the only place FFmpeg exists

**Why:** the UI, the job and the store need the schedule (which picture, which words, which gain) but
must not know filter names. `src/shared/timeline.ts` is the contract; `compileTimeline` turns it into
one argv plus a filter graph. Because the timeline is data, every layout rule (fades, offsets, audio
delays) is testable without spawning a process.

## D50. FFmpeg is resolved, never bundled, and never guessed

**Why:** static builds are ~80 MB and their licences differ per platform. Resolution is explicit path →
`LOWEND_FFMPEG` → `resourcesPath/ffmpeg` → repo `resources/ffmpeg` → `PATH`, and an explicit path that
does not exist is an immediate, actionable error rather than a silent fall-back to some other binary —
baking the wrong FFmpeg is worse than failing loudly.

## D51. Hardware encoders are preferred, but probing failures are not fatal

**Why:** a low-end machine may have no NVENC, or a driver that reports the encoder and then fails to
open it. The probe caches one choice (`nvenc` → `qsv` → `amf` → `videotoolbox` → `libx264`), and a
failed `-version`/`-encoders` call degrades to `libx264` instead of blocking the build. The chosen
encoder is shown in the UI so a surprise slow render is explainable.

## D52. Preview is the same pipeline with a scene limit

**Why:** a separate "fast path" would drift from the real one and hide bugs until the full render. A
preview builds the first three scenes through the identical steps, half-resolution, into `preview/`, so
what the user approves is what the final run produces.

## D53. Subtitles are resolved by cwd, not by escaping Windows paths

**Why:** the `subtitles` filter takes a path inside a filter graph, where `E:\...` needs drive-colon and
backslash escaping that differs between FFmpeg builds. Writing `captions.srt` next to the output and
running FFmpeg with `cwd` set to that folder means the filter only ever sees a bare file name.

## D54. Crossfade offsets accumulate from measured clip lengths

**Why:** `xfade` needs an absolute offset per transition. Deriving offsets from the index (`i × dur`)
drifts as soon as one scene is longer than another and produces black frames. The compiler tracks
`accumulated` and `offset = accumulated − fade`, and each per-clip fade is clamped to half of both
neighbours so a short scene can never be consumed entirely.

## D55. The step cache needs a nonce for the render step

**Why:** a resumed job must reuse the finished MP4, but pressing Build again with the same scenes must
actually render. `nonce = jobId` in the render step's cache key gives both: resume keeps the job id,
a new enqueue gets a new one.

## D56. Styled captions are ASS, and the SRT stays as a sidecar

**Why:** eight caption styles need per-word karaoke timing, real box borders, scale-in animation and
a blur glow, and none of that survives SRT `force_style`. A generated `captions.ass` gives the style
line full font control and per-event tags. The `.srt` is still written every render so a user can
upload subtitles separately, and timelines without a look keep the old SRT path, which is why the
existing render tests stayed green.

## D57. Fonts are copied next to the output, never named by absolute path

**Why:** a static Windows FFmpeg often cannot resolve "Arial" by name, and libass/drawtext need a real
file. But the file path goes into a filter graph, where `C:\Windows\Fonts\arial.ttf` needs escaping
that differs between builds (D53). The render copies each font into `<output>/fonts/` and rewrites the
reference to `fonts/<name>`, so `fontsdir` and `fontfile` are relative to the working directory. A font
that cannot be copied is dropped with a warning rather than failing the render: the filter then falls
back to the system default.

## D58. The Look is resolved once, in the main process

**Why:** the panel preview and the worker must not disagree. Both call the same pure `resolveLook`, and
main resolves it before queueing the job and passes the finished `TimelineLook` in the job params.
Font resolution is the only async part, so it lives in the main-process wrapper and is cached per
family; the domain stays pure and unit-testable.

## D59. A preset only ships when ten sample prompts pass an automated gate

**Why:** "it looked fine when I tried it" does not scale to six presets that each rewrite every scene
prompt. The gate compiles ten sample prompts per preset and checks the subject survives, the result is
deterministic and idempotent, the style language is present, the grade filter is non-empty and the ASS
file is valid with one dialogue line per cue. `shippedPresets()` filters the UI list, so a preset that
fails can never reach a user, and the test suite fails on the same check.

## D60. Grain uses a fixed seed

**Why:** `noise` is random per run by default, so two renders of the same timeline would produce
different files and the step cache would look broken. `all_seed=7` makes the grain deterministic, which
keeps a re-render byte-stable and lets tests assert the exact filter.

## D61. A reference frame is a hint, never a filter

**Why:** matching a frame exactly would copy its exposure and cast wholesale and can destroy the
picture. `gradeFromSwatch` shifts brightness/contrast towards the swatch and takes half of its
temperature and tint, and every knob is clamped. An unmeasured reference falls back to the automatic
grade with an explanation instead of rendering a no-op.

## Steps 11–14 decisions (shots, scene edits, seasons, formats, batch)

## D62. Shots are stored per scene and locks always win

**Why:** a hand-picked or preset shot is a deliberate choice; the Auto Director must not quietly
replace it. The director fills only unlocked scenes, and a failed/unusable model answer degrades to
the deterministic shot so the button always produces a complete set.

## D63. Scene text and scene overrides live in different stores

**Why:** the storyboard owns undoable text; SQLite owns durable per-scene provider/voice/duration
overrides. While a build holds the project lock, edits are written to a durable edit queue instead of
the snapshot the worker already took. Flushing after the build applies them without losing work or
changing a render mid-flight.

## D64. Seasons keep cast spelling and de-duplicate case-insensitively

**Why:** `@mara` and `Mara` are the same person, but silently lower-casing a user's `[CAST: Mara]`
looks like data loss. Detection is case-insensitive for identity and keeps the first written spelling.

## D65. Formats plan into ordinary scenes

**Why:** rhyme/doodle/trailer differ in how beats are chosen, not in what the renderer needs. Each
planner emits the same scene shape, so pictures, narration and the timeline stay untouched. Useful
settings that the pipeline cannot act on yet (custom singer, doodle text cards, both trailer aspects)
are reported in the UI rather than silently dropped.

## D66. Batch cap is a hard stop checked from one estimate

**Why:** an overnight queue must never wake the user with a surprise bill. The same estimator feeds
the preview and the runner; an item that would cross the cap stops the queue. The run window wraps
midnight, and the cap is re-evaluated per item rather than trusting a one-time plan.

## D67. Font family names are shared without importing Node into the renderer

**Why:** `LookPanel` needs the same family list the font resolver uses. Keeping the list in a pure
module prevents Vite from externalising `node:path` into the browser bundle.

## Steps 12A onward decisions

## D68. All writable state lives under userData

**Status:** superseded by D71 for the v2 data-root rework; retained as the Step 12A original decision.

**Why:** the reference launcher writes projects, logs and caches next to program files, which breaks clean
uninstalls and can fail in Program Files. The first layout put state in named folders under Electron's
`userData` and exposed the resolved paths in Setup. The shipped `resources/model_catalog.json` stays
read-only in the app bundle.

## D69. One supervisor owns every managed child process

**Why:** the job worker, FFmpeg, Whisper, Ollama, ComfyUI, Python engines and archive tools must survive
crashes without leaking orphaned children. A single `ProcessSupervisor` exposes restart policies,
heartbeat watchdogs, per-engine working directories/env/ports, health checks, rotating stdout/stderr
logs and graceful-then-force shutdown. Commands are absolute executable paths with argument arrays,
never PATH lookups or shell strings. Long-lived engines restart with capped exponential backoff;
one-shot commands are transient and disappear when they finish. The renderer sees the same status via
`processes:status` for every engine, and the top bar shows status pills.

## D70. The model catalog is descriptive, and the network is authoritative

**Why:** upstream links move and Hugging Face access rules change, so the shipped JSON is a starting
point, not a promise. Every download performs a runtime HEAD check before work starts; broken links are
reported to a JSONL file and surfaced in the UI. Resume uses HTTP Range on a `.part` file, and a
checksum failure is fatal except for third-party files without a trustworthy published hash, which only
warn. Tokens are encrypted and scoped to `huggingface.co` hosts so a redirect to another domain cannot
leak them.

## D71. The data root is a pointer, not a folder inside the program tree

**Why:** installed program files may be read-only and should be replaceable on uninstall, while models,
projects and caches outlive app versions. A pointer in Electron `userData` records the writable root;
the portable flag beside the app is the only case that stores data next to program files. The first-run
question avoids silently filling a small system drive, but an explicit env pointer means the choice was
already made. Moving roots copies and verifies before switching, and the old tree is left in place.

## D72. Windows kill-on-close uses a tiny compiled Job Object helper

**Why:** Node cannot call `CreateJobObject`/`AssignProcessToJobObject` without a native dependency.
A small C# helper is compiled once into the app cache with the .NET Framework `csc.exe` that ships
with Windows. The helper owns a Job Object with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, assigns each
child PID, and exits when the parent app process exits, so a crash or force-quit closes the job and
kills ComfyUI/Ollama/FFmpeg/worker children. If `csc.exe` is unavailable the app still runs; the
helper is skipped and the supervisor falls back to normal per-child stop.

## D73. Optional Python engines use a private, per-engine runtime

**Why:** Chatterbox and other optional engines must not require a system Python. The app downloads
the official **Python 3.12.10 embeddable** build from python.org, verifies the SHA-256 from the
official Windows release manifest, and keeps it under `engines/python/runtime`. Because the embeddable
build has no pip or venv, the installer enables `site`, boots a checked-in SHA-256-pinned `get-pip.py`,
installs a checked-in hash-pinned virtualenv bootstrap, and creates one venv per engine under
`engines/python/envs/<engine>`. Nothing is installed into the system Python, no PATH lookup is used,
and pip always runs as the current user. The installer refuses to run if the app itself is elevated,
so pip never inherits administrator/root rights.

Engine packages come from checked-in `--require-hashes` lock files. The Chatterbox locks pin
`chatterbox-tts==0.1.7` with `torch/torchaudio==2.6.0+cpu` or `2.6.0+cu124`. The installer tries the
offline wheel cache first, then downloads the same pinned wheels into it and installs offline.
NVIDIA detection uses absolute `nvidia-smi.exe` paths and compute capability; CUDA is selected only
for a supported GPU, otherwise the CPU build is used.

`files_plus_python_package` downloads the model files and records the engine in `pythonPending` for
the later runtime step; it does not auto-install Python in the Model Manager. The installer remains
available, "Repair environment" deletes only that engine's venv, and the venv interpreter is exposed
to `ProcessSupervisor.startEngine()`. Bundled support files are copied out of `app.asar` into the
writable data root before execution.

## D74. Renderer is untrusted; IPC is schema- and path-gated

**Why:** the renderer handles model metadata, pasted text and provider payloads. `contextIsolation`,
`sandbox`, no Node integration and a named preload keep it away from the main process. Every invoke
channel is registered through `handleIpc`, which checks the sender is the app's main frame/origin,
validates a per-channel zod schema, and then runs `assertPayloadPaths`. Paths are canonicalized
(realpath where possible), relative/UNC/device paths are rejected, and only trusted roots or files
approved by a native dialog are allowed. Settings storage remains usable because existing configured
paths are approved at startup, while new output/model/logo/Whisper paths must come from a dialog.
CSP is strict and navigation/external links are allowlisted; all permission requests are denied.

## D75. Utility process replaces `fork` so RunAsNode can be disabled

**Why:** `process.fork` depends on `ELECTRON_RUN_AS_NODE`, which the security baseline disables. The
job worker now runs in Electron's `utilityProcess`, using `process.parentPort` in the worker with a
plain-Node fallback for the smoke test. The supervisor still owns the worker, heartbeats and job
object cleanup; recovery, crash and orphan tests remain green.

## D76. Packaging, fuses, signing and update policy

**Why:** a renderer-only security model is incomplete if the packaged binary can load arbitrary Node
code. electron-builder emits an ASAR and flips the current fuse names verified against
`@electron/fuses`: `RunAsNode` off, `EnableNodeOptionsEnvironmentVariable` off,
`EnableNodeCliInspectArguments` off, `EnableEmbeddedAsarIntegrityValidation` on,
`OnlyLoadAppFromAsar` on, and cookie encryption on. `scripts/check-fuses.mjs` verifies the packaged
executable. Releases must be SHA-256 signed with a Windows certificate; `scripts/package.mjs` refuses
unsigned output unless explicitly overridden for local testing, verifies Authenticode on the app and
installer, excludes PDB/source-map files, and CI has a signed-release workflow.
No auto-updater ships. Any future updater must use the pinned-HTTPS-origin, no-downgrade,
checksum-verified `release-policy.ts`. CI runs a production-dependency audit, license scan and
CycloneDX SBOM; `SECURITY.md` documents the model.

## D77. Model downloads use a persisted single-lane queue and catalog-driven links

**Why:** downloads can be multi-GB and must survive app crashes. `model_queue` (migration 013) persists
item order, target folder and state in SQLite. One pump drains one item at a time, so shared files are
only fetched once, and `pause` aborts the active transfer into a resumable `.part`. The downloader
keeps Range resume, retries/backoff, free-disk checks and checksums; official mismatches are discarded,
while `third_party` mismatches are preserved with a warning.

All download URLs stay in `resources/model_catalog.json`; code never hard-codes model links. A newer
catalog can be supplied at `LOWEND_MODEL_CATALOG_URL` (HTTPS), validated, cached, and used without an
app release, so moved links are an operational catalog edit. Archives use the bundled `7za.exe` with
its official 7-Zip licence; `exe_installer` runs the official installer as the current user (no silent
elevation). Python-backed add-ons record `pythonPending` without installing Python in this step.
“Download all recommended” orders supported items by `requires` dependencies and group order.

## D78. Setup Center owns hardware classification and setup actions

**Why:** installation choices must match the machine and failures must be fixable without hunting
through pages. `HardwareProfiler` uses absolute `nvidia-smi.exe` and PowerShell paths to collect GPU,
VRAM, driver, CUDA/compute, CPU, RAM, disk and OS, then classifies Cloud-only / CPU / GPU 4/8/16.
The result drives the Setup Center banner, Local/Cloud cards and the Model Manager tier.

Automatic setup uses the catalog tier filter and dependency order, showing total size and estimated
minutes before queuing through the persisted Model Manager queue. Model Doctor hash-verifies files,
renames damaged files with a `.quarantine-<timestamp>` suffix and queues re-downloads. Repair
re-verifies and restarts the worker/Ollama. Error reports zip redacted logs plus system info.
Top-bar pills read the same setup snapshot and engines; each pill has the exact state as a tooltip
and opens the matching Setup Center section.

## D79. Settings is a draft dialog applied only on Save

**Why:** changing render/audio/image settings while jobs are running is surprising. Settings D keeps
a local draft (autosaved to localStorage), states that changes apply to new jobs only, and applies the
whole validated object only when Save is pressed. Native pickers approve workflow/title-font/output
paths; the existing path policy still validates every path at the IPC boundary.

`validateSettings` is browser-safe and checks ranges, enums, HTTPS/localhost engine URLs and absolute
paths. The main process validates again before persisting/importing. Export uses
`settingsExportPayload`, which deep-clones and strips secret-looking keys; API keys remain only in
safeStorage. Auto-tune reads the Setup Center hardware report to draft resolution, encoder, image/
video dimensions and voice device. The render start path maps resolution/aspect to output dimensions
and forwards the new render preferences to new jobs.

## D80. Cloud accounts validate provider keys against each provider’s own endpoint

**Why:** key checks must be real but cheap and must never leak a credential to another service. Each
provider has a fixed endpoint and header in `SecretStore`: OpenRouter key endpoint, Gemini models with
`x-goog-api-key`, Higgsfield request-status probe (404 means authenticated but missing request id), fal
usage endpoint (`403` accepted as authenticated but lacking billing permission), ElevenLabs `/v1/user`,
plus the existing OpenAI/Anthropic/Replicate/Pixabay/Pexels checks. Formats are checked before any
network call; failures clear the key. Keys remain safeStorage-only and are sent only to the provider.

The Cloud accounts page exposes these checks with notes and help links. Task model pickers show the
auto-selected connected provider, failover order, manual override and unit price. AI, visual and music
estimates carry low/high ranges (retry attempts), actual costs are recorded in the ledger, and the new
ledger page has an auto-pause-over-estimate option. The router’s existing provider-order failover is
unchanged.

## D80. Cloud keys are checked against each provider’s own cheap endpoint

**Why:** a real connection test must never send a credential to another service and must not spend
generation credits. `SecretStore` has a fixed endpoint/header per provider, verified against current
docs: OpenRouter `/api/v1/key`; Gemini `/v1beta/models` with `x-goog-api-key`; Higgsfield’s request
status probe (404 = authenticated, missing request id); fal `/v1/models/usage` (403 = authenticated
without billing permission); ElevenLabs `/v1/user`; plus existing OpenAI, Anthropic, Replicate,
Pixabay and Pexels checks. Key formats are checked before network access; failed checks clear the key.
Keys never leave safeStorage except to their own provider.

The Accounts page exposes these cards, formats, notes and help links. Task pickers show the automatic
connected-provider choice, failover list, manual override and live unit price. AI, visual and music
estimates include low/high retry ranges; actual spend remains in the ledger, now with a dedicated page
and an auto-pause-over-estimate setting. The router’s provider-order failover is unchanged.

## D81. Local engines use the same provider interface as cloud models

**Why:** local ComfyUI/Ollama/Kokoro/whisper should be selectable, priced at zero, and fail over exactly
like cloud providers. Local offerings point at adapters registered in the same router. The ComfyUI
adapter calls `ComfyUiManager`, which owns the child through `ProcessSupervisor`, checks
`/system_stats`, reuses a healthy instance, and auto-starts from the configured folder using an
absolute private Python. It submits API-format workflows to `/prompt`, waits on `/history`, and pulls
outputs from `/view`. Missing folder/Python/models return install hints; ComfyUI is excluded from
availability until a folder is configured.

Our workflows are API format and versioned in `workflows/manifest.json`, derived from Comfy-Org’s
official templates and docs.comfy.org (FLUX.2 Klein, Wan 2.2 5B/14B, ACE-Step). Tests verify every node
class and model filename is declared, with an optional on-disk check when `COMFYUI_PATH` is set.
Kokoro remains the local CPU TTS with catalog voices/speed, whisper.cpp remains the word-timing
runtime, and Ollama adapters/offerings cover local LLM and vision models. A missing engine disables
only its feature and returns an install/fix message.

## D82. Seasons owns cast once; formats and batch remain shared engines

**Why:** a season is the unit that reuses characters across episodes. The New season form collects the
season name, first episode and script, auto-detects characters, and lets the user edit descriptions and
choose who joins before creating the cast and first episode. Later episodes only add new characters.
Episode rows show script status and scene count; opening one reuses the existing storyboard/formats.

Kids Rhyme, Doodle explainer, trailers and the hook detector stay shared create-page tools instead of
duplicating pipelines in Seasons. Batch stays the overnight queue with its 200-item cap and spending
limit. Character reference sheets are generated once in Character Studio and reused through season
cast profiles.

## D83. Style library is original, gated and painted from the active image provider

**Why:** styles must be usable without borrowing studio/franchise identity. The built-ins are 36
original definitions in six visual groups plus the user’s My styles group, with neutral names,
prompt suffixes, negative prompts and colour-grade hints. The existing ten-sample gate runs per style;
only passing styles are shown. Legacy preset ids remain as compatibility entries.

Preview images are generated on demand from Setup > Style previews, one style at a time through the
same image-provider router as scenes (local ComfyUI or cloud). Previews are written under the output
folder, cached in `config/style-previews.json`, and returned as thumbnails in the look snapshot.
Custom styles keep the existing name/description/prompt/1–6 reference flow.

## D84. Long-form modes plan around existing storyboard/job primitives

**Why:** a feature-length film and a micro-drama season need structure and guardrails before they need
a second render engine. Both modes are now first-class creation modes. Short film parses screenplay
headings into Acts > Sequences > Scenes, drafts beat sheets, detects cast cues and previews one
sequence into the existing storyboard. Micro-drama validates hook/cliffhanger/title/thumbnail, 60–120
second episodes and 10–60 episode arcs, and gates export on consent and disclosure.

Both share a project style bible, use the existing character/place reference system and per-scene
source overrides, and show cost ranges/caps. Product rules are built in: copyrighted/real-person
prompt warnings, explicit voice-cloning consent, AI-content disclosure, and honest expectations for
stylised motion-from-stills. Sequence-chunked resumable render orchestration and one-click per-episode
batch export still need to be wired to the existing job/batch engines; the current UI routes to the
storyboard/build flow.

## D85. Timeline editor is a declarative view over the same render timeline

**Why:** the renderer already consumes a declarative timeline with pictures, voice, music, SFX and
captions. The editor introduces a UI model over that structure (plus clip audio) with snapping,
zoom, drag/trim, undo/redo, check-and-fix, per-line voice text, link/unlink, media import/replace and
a playhead preview. Watermark stays in the existing Look pipeline, so videos, Shorts and exports use
one watermark implementation.

Shorts and dubbing are planning surfaces with hard gates (clip count, multilingual voice and voice
consent). Optional exports generate SRT, FCPXML 1.9, Premiere xmeml v4 and CMX 3600 EDL from the
editor timeline; Apple/Adobe documentation endpoints were blocked here, so these use the stable
published schema versions. Re-record, imported media persistence and language TTS execution remain to
be wired into the narration/visual stores and provider workers.

## D86. In-app guide, licences, packaging and QA are part of the product

**Why:** users should not need a website to learn the app or check licences. The How-to page is a
searchable two-pane guide with 19 i18n topics, five-step quick start, comparison table and jump links,
using the real button names. Settings lists third-party libraries and every catalog model.

Packaging stays per-user and unprivileged (`perMachine:false`, `allowElevation:false`, `asInvoker`),
with read-only program files and the movable data root. Cache folders named for old versions are
removed at startup. Releases remain signed/Authenticode-checked with fuses; any updater must use the
HTTPS pinned-origin/SHA/no-downgrade policy plus `assertMinimumVersion`. Crash reports are opt-in and
local-only. Defender false-positive submission and later macOS notarization are documented operational
steps. QA covers CPU-only/GPU profiles and the install/resume/network/disk/dead-link checklists.

## D87. Offline licences use Ed25519 and never ship the private key

**Why:** the app must verify a Pro key with no server while keeping signing material offline. The
developer CLI generates an Ed25519 keypair outside the repo; only the raw 32-byte public key is
embedded. A licence is URL-safe Base64 of JSON payload bytes plus a 64-byte signature, verified with
Node `crypto.verify(null, …)`, then tier/expiry/machine/clock checks. Keys are stored through the
encrypted SecretStore, not config.json. The Pro page shows friendly Free/Active/Expired/Moved/Invalid
states and never locks free features.

Offline keys can be copied or the client patched; controls are optional machine binding, an admin
reissue log, an optional online revocation check with offline grace, and keeping expensive paid work
server-side. Transfer counts cannot be enforced offline. The admin CLI (`scripts/license-admin.mjs`)
is excluded from packaging.

## D88. New screens use semantic tokens and the typed design-system kit

**Why:** pages had grown with hard-coded slate/indigo utilities and inconsistent primitives. The token
layer now defines semantic colours, spacing, radius, type, elevation, focus and motion (with reduced
motion) for both themes. The typed kit provides every common primitive and documents the interaction
rules: one primary action per card/row, overflow menus for secondary actions, icon+text statuses, 36 px
targets and visible focus rings. Existing screens are not redesigned in this step; they migrate
gradually. `#/dev/ui-kit` is hidden from navigation and its dark/light Playwright snapshots gate visual
regressions.

## D89. Models v2 separates presentation data from technical catalog data

**Why:** the Step 12 download engine needs URLs, filenames and checksums, but none of that belongs in the
list UI. `model_catalog_v2.json` adds plain descriptions, approximate byte sizes, short licences, badges,
requirements and a developer-notes field while retaining the engine fields. The screen renders only
presentation fields; developer notes/URLs/filenames are confined to the closed Details drawer.

Rows use the design system with one primary action and an overflow menu. The action column has a fixed
168 px track at ≥900 px and stacks under the text below that, identically for every row. Download
opens a Save-to dialog when no folder is remembered; the persisted queue, download engine and model
manager are unchanged. Playwright snapshots cover 1280/1024/800 in both themes and assert action-column
alignment, no developer text in the list, and Download → dock behavior. One-off folder overrides and
automatic HEAD prefetch are explicitly left for later.

## D90. One stepper owns the project workflow

**Why:** two parallel navigations (FlowRail + Create/Storyboard/Look/Music/Build tabs) made the same
project feel like separate tools. The tab bar is gone; a single `StageStepper` orders Script, Voice,
Look, Cast, Places, Storyboard, Music and Build, and Voice/Cast/Places now render inside that shell so
Back/Next and status stay consistent.

`getStageStatus` is pure and drives state, summaries and jumpable requirements. Defaults make Voice and
Look done, Cast/Places optional, Storyboard/Music scene-dependent, and Build dependent on scenes plus a
usable voice engine; missing pictures are auto-filled at build, not a lock. Locked stages remain
clickable and open a “Do these first” dialog, so no dead controls exist. The last stage is stored per
project in localStorage.

## D91. Storyboard workbench reuses the visuals/shots job engine

**Why:** the generation pipeline and its invariants already live in `planVisuals`, the visuals store,
the shots director/store and the job engine. The Storyboard workbench adds only the experience:
a toolbar, a row-windowed virtual grid with aspect thumbnails/status/badges/cost, a selected-scene
inspector and a filmstrip. Pacing changes recompute the plan and live estimate; Fill all missing queues
the existing resumable job; Auto Director calls the existing lock-aware director; per-scene Shot Builder
uses the existing manual-lock API.

The legacy detailed panels/cards still render in an accessibility-only shell so older keyboard and test
flows remain valid until they are migrated. The grid is windowed by fixed row height rather than a
virtualization dependency, keeping 200-scene scenes cheap. Rules (every scene maps to a picture, own
[IMG:] anchors, per-group regeneration and prompt-hash caching) remain covered by the core tests.

## D92. Music mix is compiled, not faked

**Why:** the music panel previously wrote mix settings into the plan and then ignored them at render
time, so "duck under voice", fades and loudness were decorative. They now live in one place —
`Timeline.mix` plus per-cue `fadeInSec`/`fadeOutSec`/`loop` — and both the audio-only preview and the
final video compile them through the same FFmpeg chain: `afade` in/out before `adelay`,
`sidechaincompress` keyed off narration (threshold and ratio derived from `duckStrength`), then
`loudnorm` at `loudnessTargetLufs` (default -16).

Fades are clamped to half the clip/bed length, so a two-second fade on a one-second bed still ends
cleanly instead of muting the whole cue. `compileAudioPreview` renders the first 30 seconds as a
160 kbps MP3 and the main process returns it as a `data:` URL, because the renderer CSP blocks
`file://` media and a second protocol handler for audio was not worth the attack surface.

Imported music and SFX are copies, never references: the picker's result is approved by
`pathPolicy.addFile`, copied into `<libraryDir>/audio/{music|sfx}/`, and an optional
`<file>.license.json` is stored beside it so attribution survives later moves.

## D93. A build is one resumable job with honest, per-scene recovery

**Why:** the old Render panel exposed a preview and a full button but hid the cost of what would run
and stopped the whole job on the first bad scene. The Build stage now starts with a pre-flight whose
checks are computed in main (real keys, catalog prices, learned render speed, `statfs`) by a pure
`buildPreflight`; the same function is unit-tested with fixtures. The estimate is a range because
retries are real: the low end is one attempt, the high end multiplies by the retry policy.

Modes are job params, not UI-only: `preview` trims the step list to three scenes, `full` always
re-encodes (its cache key includes a per-enqueue nonce), and `changed` omits the nonce so an
untouched storyboard returns the previous MP4. Voice and picture steps catch their own errors and
return `{ failed, error }`, so a provider outage costs one scene, not the build; the timeline already
fell back to neighbouring pictures, and a generated neutral PNG now covers a build where every
picture failed. A spending cap stops the job (a deliberate stop, not a per-scene failure) once the
cost ledger crosses it.

Progress is derived on the renderer from the job's steps (`voice-*`, `picture-*`, `timeline`,
`render`, `export`) by `mapBuildProgress`, so the worker protocol did not grow. A cheap `export` step
stats the MP4 and records failed scenes; the history row (migration 014) also stores mode, file size
and actual spend summed from the ledger since the job started.

The finished MP4 is played through `lowend-media://media?path=…`, served only for files inside the
configured output folder. That keeps `media-src` free of `file:` while still allowing seeking and
range requests, which a `data:` URL cannot do for a 100 MB video.

## D94. Studio titles persist one resumable snapshot and hash-approve each part

**Why:** long-form work needs to stop between episodes and reopen exactly where it stopped, and an
approval must mean something. A Studio title stores one JSON snapshot of the workspace (form, project,
look, music, lyrics, view, focused scene) plus format/position in SQLite, so the title library can
resume the exact stage and point without reimplementing any of the existing engines. The eight parts
reuse the same stage names as the single-video flow.

Approvals are rows of `{stage, version hash, user, time}`. The hash is taken from the part's own
artifact subset (script text; cast; places; scenes; narration inputs; look; music; everything for
build), so editing unrelated data does not invalidate a part. A stage is approved only when its newest
hash matches and every earlier stage is approved; a mismatch or an upstream break marks the stage and
everything after it stale. Staleness is recomputed on every save and approval and mirrored to the
`stale` column so reopening shows the same badges.

Studio folders are named by sanitised title, not by id: the id-to-folder mapping is a table, and
collisions get ` (2)` suffixes. Renaming moves the folder and keeps the mapping, so the human folder
name can change without breaking references. The master DOCX is generated with `docx` on create,
approval, rename and on demand; it is a record, never the source of truth.

Continuity is a ledger, not a chat log: the bible and each episode summary are stored, but both stay
draft until approved. The context builder includes only approved material, gives the bible a fixed
share of the token budget, then the newest summaries, then older ones retrieved by keyword overlap.
The checker is deterministic (dead/alive, relationship flips, missing scene citations, duplicate
episodes) so two runs on the same ledger always agree.

## D95. Ship only documented provider endpoints and discover models at runtime

**Why:** guessing a provider URL or model id is how a "supported provider" turns into a support
ticket. The provider layer now has one OpenAI-compatible chat adapter (OpenAI, DeepSeek, Moonshot,
Qwen DashScope, xAI, Zhipu), an Anthropic Messages adapter, existing Gemini, OpenAI Images, Gemini
image generation and a generic fal runner. Each adapter maps HTTP failures through the existing
normalisation layer, so retries, rate limits, failover and ledger costs stay in one place.

Providers declare an optional `modelsPath`. After a key is saved, the main process calls that list
endpoint with the decrypted key, filters the block list, caches ids with a fetch timestamp (migration
016) and the vault shows a model select. Providers without a list endpoint say so and fall back to
the capability catalog; no empty dropdown is shown.

The capability registry is data (`video_model_capabilities.json`) with `verifiedOn`, sources, status
and route limits, and an optional remote refresh via `LOWEND_CAPABILITIES_URL`. Anything not verified
is marked `unverified`; nothing is enabled by default from a guessed id. Sora and OpenAI Videos ids
are dropped in catalog parsing, detection and UI rendering, not merely hidden in one component.

Custom endpoints, BytePlus, Kling and MiniMax remain follow-ups because their docs could not be
verified here; the code keeps disabled catalog entries and notes instead of fabricating endpoints.

## Open

- Packaging (electron-builder vs forge) and auto-update
- Whether jobs need concurrency > 1 (would need a lease per worker)
- Real persistence for Projects/Seasons (today they are placeholders and `projectId` is generated
  per renderer session)
- Whether to ship a bundled FFmpeg (licence/size) or keep the user-supplied static build
- Durable per-project look settings: the look currently lives in `settings.json` (shared) plus the
  `my_styles` table, because `projectId` is not persisted yet
