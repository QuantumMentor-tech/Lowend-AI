# Lowend AI Video

Desktop app (Windows first) that turns an idea, novel, or script into a finished video—built for creators without a strong GPU. It supports local CPU and Vulkan engines alongside cloud providers for text, images, video, and voice, with graceful fallback when an engine or API key is missing.

## Feature Overview

- **Creation Modes**: Single video, Seasons, Kids Rhyme, Doodle explainer, Short-film/movie, Micro-drama, and 8-part **Director Studio** (Story Bible → Entities → Novelisation & chunked TTS → Asset-First Sheets & Voices → Screenplay → 2/3-Frame Scene Breakdown → Screening Room).
- **Three Searchable Libraries**:
  - **Consistency Library**: `@tag` handles (rename-safe, aliases, collision checks), Tag Linter, consistency image sheets, linked Voice profiles, Project/Global scope, version history, and import/export.
  - **Camera Angle Library**: Style presets (Cinematic, Cartoon, Anime, Donghua), AI-proposed schema-validated JSON presets, and model capability mapping.
  - **Novel Library**: Project > Season > Chapter/Episode text + narrated audio, version history, and `.docx`/`.pdf`/`.txt` export.
- **Prompt Compiler & Model Capability Adapter**: Selective `@tag` injection, visual+voice dual binding, capability validation (`resources/video_model_capabilities.json`), reference trimming, audio strategy selection, Preflight/Dry-run screen, and last-frame chaining.
- **Screening Room & Reserved Editor**: Per-scene approve/regenerate, side-by-side take comparison, MP4/FCPXML/Premiere/EDL/SRT export, and a reserved Editor tab backed by the `lowend-timeline-v1` JSON contract.
- **External Model Scanner & Tiered Execution**: Recursive header-only inspection (`.safetensors`, `.gguf`, `diffusers`, ONNX, ComfyUI) against `resources/model_architecture_allowlist.json`; hardware probe + feasibility estimator routing across **Tier 1 (Vulkan `llama.cpp` / `stable-diffusion.cpp`) → Tier 2 (CPU) → Tier 3 (Cloud)**.
- **First-Run, Help Centre & Cost Transparency**: 3-step Welcome ("Check my PC", "Choose how to make videos", "Try the 1-minute sample"), mode sample projects, searchable Help Centre with real-error troubleshooting table, printable Quick-Start PDF export, and a **What it costs** Local vs Cloud live estimator.
- **Compliance, Beta & Release Pipeline**: Auto-generated Licences screen & `THIRD_PARTY_NOTICES.txt`, Terms/Privacy placeholders (`docs/PRIVACY_AND_DATA.md`), first-run & per-use voice-cloning consent, YouTube AI-content disclosure & attribution export, prompt Content Guard, in-app Feedback bundle (secret-redacted diagnostics zip + screenshot), opt-in anonymous usage counters, post-update Release Notes, per-user NSIS installer/uninstaller, Ed25519-signed update & remote catalog verification, and weekly CI link/deprecation checks.

## Documentation

- [User guide](docs/USER_GUIDE.md) · [Privacy & local data](docs/PRIVACY_AND_DATA.md)
- [Architecture](docs/ARCHITECTURE.md) · [Audit](docs/AUDIT.md) · [Known issues](docs/KNOWN_ISSUES.md)
- [Packaging, signing & release](docs/PACKAGING.md) · [Maintenance & release checklist](docs/MAINTENANCE_AND_RELEASE_CHECKLIST.md)
- [Microsoft Defender submission](docs/DEFENDER_SUBMISSION.md) · [macOS build & notarization](docs/MAC_BUILD_AND_NOTARIZATION.md)
- [QA checklist](docs/QA.md) · [Soak tests](docs/SOAK_TESTS.md) · [Beta dashboard spec](docs/BETA_DASHBOARD.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Third-party licences](docs/LICENSES.md)
- [Security model](SECURITY.md) · [Progress](docs/PROGRESS.md) · [Decisions](docs/DECISIONS.md)

The in-app **How to use** page is the searchable primary guide.

## Requirements

- **Node.js >= 22.5** (built-in `node:sqlite`; Node 22.14+ / 24+ recommended)
- **npm 10+**
- Windows 10/11 for the desktop build (macOS signing/notarization checklist is in `docs/MAC_BUILD_AND_NOTARIZATION.md`)
- Optional: Vulkan-capable GPU or NVIDIA GPU for local engines; FFmpeg; ComfyUI; Ollama

## Quick start

Double-click **`run.bat`** on Windows. It checks Node/npm, installs dependencies on first run, builds, and opens the app.

`run.bat` flags:
- `--fast` — skip the build when `dist/` and `dist-electron/` already exist
- `--dev` — Vite + Electron hot reload
- `--check` — verify Node, dependencies, build, and Electron without opening a window
- `--verify` — run `npm run verify` (`typecheck`, `lint`, `test`, `build`)
- `--notices` — regenerate `resources/THIRD_PARTY_NOTICES.txt`

From a terminal:

```bash
npm install
npm run dev          # Vite + Electron hot reload
npm run build
npm start
```

## Data layout

Program files are read-only. Writable state lives in the movable data root (default `%LOCALAPPDATA%\Lowend AI Video`):

```
config/      config.json, lowend.db, secrets.json (encrypted), models.json, catalogs
projects/    project data and render outputs
seasons/     library/ assets/ examples/
models/      engines/ tools/ workflows/ downloads/ cache/ logs/ batches/
```

Precedence: portable `portable.flag` → `LOWEND_DATA_DIR` → saved pointer → default. Setup Center shows and moves the root. Old `vX.Y.Z` cache folders are cleaned at startup.

## Quality gates & maintenance scripts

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
node scripts/generate-notices.mjs
node scripts/check-catalog-links.mjs
node scripts/check-provider-deprecations.mjs
```

## Local and cloud models

All capabilities use unified provider interfaces and data files (`resources/catalog.json`, `resources/model_catalog_v2.json`, `resources/video_model_capabilities.json`). Cloud keys live in encrypted `SecretStore`; local engines need no key.

- **Local:** Tier 1 Vulkan (`llama.cpp`, `stable-diffusion.cpp`), Tier 2 CPU fallback, ComfyUI (FLUX.2 Klein, Wan 2.2 5B/14B, ACE-Step workflows in `workflows/`), Ollama, Kokoro CPU TTS, whisper.cpp.
- **Cloud:** OpenRouter, Google AI / Gemini, OpenAI, Anthropic, ElevenLabs, Runway, Kling, Higgsfield, fal.ai, Replicate, Pixabay/Pexels where configured.
- **Costs:** Low–high estimates include retries; every attempt is recorded in the ledger; optional auto-pause clamps batch runs to 120% of the projected plan.

## Security and packaging

- Electron `contextIsolation`, `sandbox`, no Node integration/webview, typed preload, strict CSP/navigation allowlist, `safeStorage`-only secrets.
- ASAR integrity fuses (`scripts/check-fuses.mjs`), `RunAsNode`/inspect/options-env disabled; utility-process worker.
- Per-user NSIS install (`perMachine: false`, `allowElevation: false`), uninstall prompt to keep or remove user data and downloaded models (`build/installer.nsh`), Authenticode signing, `SHA256SUMS.txt`, and `THIRD_PARTY_NOTICES.txt`.
- Includes Ed25519 verification for release manifests and remote catalog bundles. For this release, install app updates manually using the Windows installer.

## License

Application code is MIT — see [LICENSE](LICENSE). Libraries, models, and services keep their own terms; see [THIRD_PARTY_NOTICES.txt](resources/THIRD_PARTY_NOTICES.txt), [docs/LICENSES.md](docs/LICENSES.md), and Settings → Third-party licences.
