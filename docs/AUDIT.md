# Repository Audit (Step 30 Re-Run)

Date: 2026-12-11
Scope: `d:\App Winrar Files\Lowend Ai App (working)`
Changes made by this audit: `docs/AUDIT.md` and `docs/KNOWN_ISSUES.md` only. No application features were added.

---

## Verification suite results (run 2026-12-11)

| Command | Result |
|---|---|
| `npm.cmd run typecheck` (`tsc --noEmit`) | **PASS** (exit 0, 0 errors) |
| `npm.cmd run lint` (`eslint .`) | **PASS** (exit 0, 0 errors) |
| `npm.cmd run audit:prod` (`npm audit --omit=dev --audit-level=high`) | **PASS** (exit 0, 0 vulnerabilities) |
| `npm.cmd run licenses` (`license-checker --production --summary`) | **PASS** (exit 0; 66 prod packages: 59 MIT, 2 ISC, 1 BSD-3-Clause, 1 MIT/GPL-3.0-or-later, 1 MIT/Zlib, 1 BlueOak-1.0.0, 1 UNLICENSED root) |
| `npm.cmd test` (`vitest run`) | **93 files passed, 1 failed, 1 skipped (95 files); 952 tests passed, 1 failed, 2 skipped (955 tests)** |

* **1 failing test:** `tests/core/security.test.ts:42` (`path policy > allows configured roots and files, but rejects traversal outside them`) — Windows 8.3 short temp path (`ZMCOMP~1`) returned by `os.tmpdir()` vs `fs.realpathSync` long path (`ZM COMPUTERS`). See `docs/KNOWN_ISSUES.md`.
* **2 skipped tests:** opt-in `tests/integration/python-runtime.test.ts` and opt-in `tests/core/microdrama-e2e.test.ts` (`LOWEND_REAL_E2E=1` real-provider spending-cap run).

---

## Requirements & Feature Matrix

Status legend: **Built** = implemented and covered by passing tests; **Partial** = implemented with a documented gap or unverified external dependency; **Missing** = not implemented.

| # | Area | Status | Evidence (File / Function / Test) | Remaining Gap |
|---|---|---|---|---|
| 1 | Project docs & in-app guide | **Built** | `docs/{ARCHITECTURE,DECISIONS,PROGRESS,USER_GUIDE,AUDIT,KNOWN_ISSUES}.md`; `src/renderer/features/howto/topics.ts` (`GUIDE_TOPICS`, 24 topics including `studio-mode`, `libraries`, `screening-room`, `execution-tiers`); `tests/ui/howto.test.tsx` | `docs/PROGRESS.md` retains legacy mojibake in older headings |
| 2 | Script DSL, Doctor, Scene ops | **Built** | `src/core/script/{parser,doctor,scenes,presets}.ts` (`parseScript`, `runDoctor`, `applyFix`); `tests/core/{golden,malformed,doctor,scenes}.test.ts` | None |
| 3 | Electron + React + TS scaffold | **Built** | `electron/{main,preload}.ts`, `src/renderer/App.tsx`, `scripts/build-electron.mjs`; `tests/ui/shell.test.tsx` | None |
| 4 | SQLite schema & migrations 001–018 | **Built** | `src/core/db/{sqlite,migrate}.ts`, `src/core/db/migrations/001..018`; `tests/core/db.test.ts` (18 migrations verified) | None |
| 5 | Resumable job engine | **Built** | `src/core/jobs/{engine,store,types}.ts` (`JobEngine`, `JobStore`); `tests/core/jobs-{engine,store}.test.ts` | None |
| 6 | Settings, Appearance & WCAG contrast | **Partial** | `electron/settings-store.ts`, `src/core/settings/{schema,validate,contrast}.ts` (`contrastRatio`, `isContrastReadable`, `validateSettings`), `src/renderer/pages/SettingsPage.tsx`; `tests/core/{settings,appearance}.test.ts`, `tests/ui/settings-d.test.tsx` | Legacy literal UI strings remain in some `.tsx` files outside `en.json` |
| 7 | Secret storage & security | **Partial** | `electron/secret-store.ts`, `electron/ipc-guard.ts`, `src/core/logging/redact.ts`, `src/core/security/{path-policy,release-policy}.ts`; `tests/electron/secret-store.test.ts`, `tests/core/security.test.ts` | `security.test.ts:42` fails on Windows 8.3 short `TMP` paths; worker receives all keys (`ai.allKeys`) |
| 8 | Create UI, Script Writer, Improve, Hook Doctor | **Built** | `src/core/ai/{scriptWriter,improveScript,hookDoctor,validate}.ts`, `src/renderer/features/script/CreateView.tsx`; `tests/core/{ai-services,ai-prompts}.test.ts` | Two hook scorers (`core/hooks/analyze.ts` vs `core/ai/hookDoctor.ts`) |
| 9 | Provider abstraction, catalog & extended adapters | **Built** | `src/core/providers/{router,catalog,registry,errors,capabilities,blocked,models}.ts`, `resources/{catalog,video_model_capabilities}.json`; `tests/core/{providers,providers-router,providers-extended,reliability}.test.ts` | Live vendor calls not run without `LOWEND_REAL_E2E=1` |
| 10 | Cost estimation & ledger | **Partial** | `src/core/costs/{estimator,ledger}.ts`, `src/core/build/estimate.ts`, `src/renderer/pages/LedgerPage.tsx`; `tests/core/{cost-ledger,build}.test.ts` | Voice Studio narration & Character portrait generation lack pre-call cost badges; per-asset cost not stored on `visual_assets` |
| 11 | Narration, Voice Studio & Captions | **Built** | `src/core/narration/*`, `src/core/audio/{srt,whisper}.ts`, `src/renderer/pages/VoiceStudioPage.tsx`; `tests/core/{narration,tts-adapters,audio}.test.ts`, `tests/ui/voice-studio.test.tsx` | Live Kokoro ONNX / whisper.cpp runs not executed in CI |
| 12 | Visuals, Character Studio & Look | **Built** | `src/core/visuals/*`, `src/core/characters/*`, `src/core/look/*`; `tests/core/{visuals-plan,visuals-fill,characters,look}.test.ts` | Live image provider calls mocked in tests |
| 13 | Timeline compiler, Render & Scene edit | **Built** | `src/core/render/{timeline,build,compiler,service,job}.ts`, `src/core/scene-edit/*`; `tests/core/{render,scene-edit}.test.ts` | Two audio-mix chains in `core/render/compiler.ts` |
| 14 | Music & SFX | **Partial** | `src/core/music/*`, `electron/music-library.ts`; `tests/core/{music,music-import}.test.ts`, `tests/ui/music-panel.test.tsx` | Cloud music/SFX adapters (`replicate/musicgen`, `replicate/audiogen-sfx`) remain `enabled: false` |
| 15 | Shot Builder, Seasons, Formats, Batch | **Built** | `src/core/{shots,seasons,formats,hooks,longform,batch}/*`; `tests/core/{shots,seasons,formats,hooks,longform,batch}.test.ts` | None |
| 16 | Three Searchable Libraries (Consistency, Camera, Novel) + Tag Linter | **Built** | `src/core/consistency/{store,linter}.ts` (`ConsistencyStore`, `lintPromptTags`, `rewriteTagInPrompt`), `src/core/camera/{presets,store,ai,mapper}.ts` (`CameraPresetStore`, `proposeCameraPreset`, `mapPresetToVideoModel`), `src/core/novels/{store,pdf,export}.ts` (`NovelStore`, `buildPdfBuffer`, `exportNovelChapter`), `src/renderer/pages/{ConsistencyLibraryPage,CameraLibraryPage,NovelLibraryPage}.tsx`, `src/renderer/components/PromptTagLinter.tsx`; `tests/core/libraries.test.ts`, `tests/ui/libraries.test.tsx` | None |
| 17 | Director Studio 8-Part Pipeline (Bible -> Cast/World -> Novel/TTS -> Assets -> Screenplay -> Breakdown/Keyframes) | **Built** | `src/core/director/{bible,entities,novelise,assets,screenplay,breakdown}.ts`, `src/renderer/features/studio/DirectorWorkflowPanel.tsx`, `src/core/studio/{service,store,folders,docx,continuity}.ts`; `tests/core/{director,studio,microdrama-e2e}.test.ts`, `tests/ui/{director,studio}.test.tsx` | Real-provider E2E test is opt-in (`LOWEND_REAL_E2E=1`) |
| 18 | Prompt Compiler & Model Capability Adapter | **Built** | `src/core/compiler/{compiler,runner}.ts` (`compileScenePrompt`, `compileBreakdownPreflights`, `submitCompiledVideoJob`, `UnknownTagError`), `resources/video_model_capabilities.json`; `tests/core/compiler.test.ts` (5 models x 2/3 frames x ref overflows) | None |
| 19 | Screening Room & Reserved Editor Contract | **Built** | `src/core/screening/store.ts` (`ScreeningStore`, `exportScreeningEpisode`), `src/core/editor/contract.ts` (`TimelineContractSchema`, `exportTimelineJson`, `importTimelineJson`, `buildTimelineFromEpisode`), `src/renderer/pages/ScreeningRoomPage.tsx`; `tests/core/screening.test.ts`, `tests/ui/screening.test.tsx` | None |
| 20 | External Model Folder Scanner (Header-Verified) | **Built** | `src/core/models/scanner.ts` (`scanModelFolder`, `loadArchitectureAllowlist`), `resources/model_architecture_allowlist.json`, `src/renderer/pages/ModelsPage.tsx`; `tests/core/model-scanner.test.ts` | None |
| 21 | Execution Tiers (Vulkan / CPU / Cloud), Hardware Probe & Official Catalog | **Built** | `src/core/system/vulkan-probe.ts` (`probeVulkanHardware`, `runEngineBenchmark`, `estimateFeasibility`), `src/core/providers/{tier-router,local-cpp}.ts` (`routeExecutionTier`, `makeLlamaCppAdapter`, `makeStableDiffusionCppAdapter`), `resources/model_catalog_v2.json` (`llama_cpp_vulkan`, `stable_diffusion_cpp_vulkan`); `tests/core/tiers.test.ts` | Live `llama-server`/`sd` binary downloads not run in CI |
| 22 | Packaging, Signing, Release & Dead Code Cleanup | **Partial** | `electron-builder.yml`, `.github/workflows/{security,release}.yml`, `scripts/{package,check-fuses}.mjs`; dead files (`EnginePills.tsx`, `RenderSettingsPanel.tsx`, `lib/flow.ts`) removed | Windows Authenticode signing secrets (`WINDOWS_CSC_LINK`) not configured in repo |

---

## Summary
* **Built:** 17 areas
* **Partial:** 5 areas (see `docs/KNOWN_ISSUES.md` for severity, workaround, and owner)
* **Missing:** 0 areas
