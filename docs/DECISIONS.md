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

## Open (Step 7)

- Provider interfaces and the estimate-before-spend flow
- Packaging (electron-builder vs forge) and auto-update
- Whether jobs need concurrency > 1 (would need a lease per worker)
