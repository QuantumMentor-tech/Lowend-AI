# Architecture

- **Electron main** (`electron/main.ts`): window/security, IPC guard/schema/path policy, settings,
  data storage, provider routing, model manager, ComfyUI manager, hardware detection, error reports.
- **Renderer** (`src/renderer`): React pages and feature panels. It never touches Node, fs or child
  processes; all effects go through typed preload IPC.
- **Worker** (`electron/worker`, `src/core/jobs`): persisted job queue, FFmpeg rendering, whisper
  captions. It is a supervised utility process with recovery and kill-on-close.
- **Core** (`src/core`): pure parsers/planners plus stores: script, scenes, seasons, look/styles,
  visuals, narration, music, render timeline/compiler, providers, costs, editor exports.
- **Process supervisor**: owns every child engine (worker, FFmpeg, whisper, Ollama, ComfyUI, Python,
  archive tools), with absolute paths, ports/health, logs, backoff and Windows Job Object cleanup.
- **Data root** (Step 12A): program files read-only; writable `config/projects/models/engines/logs/...`
  under a movable data root. `config/config.json` is schema-versioned; the DB is SQLite.
- **Cloud/local providers** use one adapter interface and catalog offerings. Local ComfyUI/Ollama/Kokoro
  are optional; missing engines disable only their feature and return install hints.
- **Security**: contextIsolation/sandbox, schema/path-guarded IPC, strict CSP/navigation, safeStorage
  secrets, ASAR integrity fuses, signed releases, update policy and optional local crash reports.
