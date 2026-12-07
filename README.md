# Lowend AI Video

Desktop app (Windows first) that turns a script into a finished video for people without a strong GPU.
It supports local engines on a supported NVIDIA GPU and cloud providers for text, images, video and
voice, with graceful fallback when an engine or key is missing.

Current feature set:

- Single video, seasons, Kids Rhyme, Doodle explainer, short-film/movie and micro-drama modes
- Script DSL + Doctor, AI writers, Hook Doctor, Smart Director, shot lists and scene editing
- Character Studio (reference sheets), Places, per-character voices, Kokoro CPU voices, whisper.cpp
- ComfyUI local image/video/music (FLUX.2 Klein, Wan 2.2, ACE-Step) + cloud adapters
- Timeline editor, watermark, Shorts maker, dubbing plans, SRT/FCPXML/Premiere/EDL exports
- Model manager (persisted queue, resume, checksums), Setup Center, Cloud accounts, cost ledger
- 36 original styles with Style previews, searchable in-app How-to guide, third-party licence screen
- Offline Ed25519 Pro licences, signed-release/fuse security, per-user packaging and QA docs

## Documentation

- [User guide](docs/USER_GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Packaging/signing/release](docs/PACKAGING.md)
- [QA checklist](docs/QA.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Third-party licences](docs/LICENSES.md)
- [Security model](SECURITY.md)
- [Progress and decisions](docs/PROGRESS.md) Â· [docs/DECISIONS.md](docs/DECISIONS.md)

The in-app **How to use** page is the searchable primary guide.

## Requirements

- **Node.js >= 22.5** (built-in `node:sqlite`; Node 24+ recommended)
- **npm 10+**
- Windows 10/11 for the desktop build (macOS/Linux untested; macOS notarization is future work)
- Optional: NVIDIA GPU/driver for local ComfyUI/Ollama; FFmpeg; ComfyUI; Kokoro/whisper files

## Quick start

Double-click **`run.bat`** on Windows. It checks Node/npm, installs dependencies on first run, builds,
and opens the app. Flags: `--fast` (skip build if artifacts exist), `--dev` (Vite + Electron) and
`--check` (verify setup without opening a window).

From a terminal:

```bash
npm install
npm run dev          # Vite + Electron hot reload
npm run build
npm start
```

## Data layout

Program files are read-only. Writable state lives in the movable data root (default
`%LOCALAPPDATA%\Lowend AI Video`):

```
config/      config.json, lowend.db, secrets.json (encrypted), models.json, catalogs
projects/    project data and render outputs
seasons/ library/ assets/ examples/
models/ engines/ tools/ workflows/ downloads/ cache/ logs/ batches/
```

Precedence: portable `portable.flag` â†’ `LOWEND_DATA_DIR` â†’ saved pointer â†’ default. Setup Center shows
and moves the root. Old `vX.Y.Z` cache folders are cleaned at startup.

## Quality gates

```bash
npm run typecheck
npm run lint
npm test              # Vitest unit + DOM
npm run test:worker   # worker smoke, temp DB
npm run test:e2e      # Playwright against real Electron
npm run verify        # typecheck + lint + tests + build
npm run audit:prod    # production dependency audit
npm run sbom          # CycloneDX SBOM
npm run licenses      # production licence summary
```

## Local and cloud models

All capabilities use one provider interface and `resources/catalog.json`; model ids, prices, endpoints
and licences are data. Cloud keys live in encrypted `SecretStore`; local engines need no key.

- **Local:** ComfyUI (FLUX.2 Klein, Wan 2.2 5B/14B, ACE-Step workflows in `workflows/`), Ollama LLM/
  vision, Kokoro CPU TTS, whisper.cpp word timings. Missing engines disable only their feature.
- **Cloud:** OpenRouter, Google AI, Higgsfield, fal.ai, ElevenLabs (accounts page validates keys),
  plus OpenAI/Anthropic/Replicate/Pixabay/Pexels where configured.
- **Costs:** lowâ€“high estimates include retries; every attempt is recorded in the ledger; optional
  auto-pause clamps batch runs to 120% of the projected plan.
- **Failover:** provider-order retry/failover skips unconnected or unsupported providers.

## Security and packaging

- Electron `contextIsolation`, `sandbox`, no Node integration/webview, typed preload.
- Schema/path-validated IPC, strict CSP/navigation allowlist, safeStorage-only secrets.
- ASAR integrity fuses, `RunAsNode`/inspect/options-env disabled; utility-process worker.
- Per-user NSIS install, no admin, read-only program files; signed release with Authenticode checks.
- Minimum-version update gate, versioned cache cleanup, opt-in local crash reports.
- Offline Ed25519 Pro licences: private key stays outside the repo; only the 32-byte public key is
  embedded. See the Pro page and `scripts/license-admin.mjs` (not packaged).

## Known limitations

- Live paid provider calls and real ComfyUI/Ollama/Kokoro/FFmpeg encodes are not run by CI.
- The foreground job engine is single-worker by design; long-form sequence-chunked orchestration and
  per-episode batch export still route through the existing build/batch flow.
- Re-recorded lines/imported media in the timeline and dubbing execution still need persistence into
  the narration/visual stores; the UI stages those edits.
- FFmpeg is not bundled; point Settings at a static build or `LOWEND_FFMPEG`.
- Apple/Adobe interchange docs were blocked during implementation; exports use stable FCPXML 1.9,
  Premiere xmeml v4 and CMX 3600 schemas.
- Offline licences can be copied; transfer limits rely on admin reissue/revocation. Free features are
  never locked.
- Only English ships; add `src/renderer/i18n/<code>.json` and register it.

## License

Application code is MIT â€” see [LICENSE](LICENSE). Libraries, models and services keep their own terms;
see [docs/LICENSES.md](docs/LICENSES.md) and Settings â†’ Third-party licences.
