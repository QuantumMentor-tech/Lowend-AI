# Project Brief

## Product

A desktop app (Windows first, Mac later) that turns a script into a finished video for users without a strong GPU.

- AI work runs in the cloud, using API keys the user supplies.
- Rendering runs locally with FFmpeg, so no GPU is needed.
- Visuals come from stock footage and AI-generated stills with camera moves (pan, zoom, etc.).

## Modes

1. **Single video**: one script, one finished video.
2. **Season**: many episodes that share a persistent cast and persistent places.
3. **Kids Rhyme**: rhyme and song style videos for children.

## Core promise

- **Consistent characters and places** across scenes and episodes.
- **Per-scene editing**: change one scene (text, voice, visual, timing) and re-build only that scene.
- **Cost shown before spending**: the user sees an estimate before any paid call is made.

## Architecture

- **Electron main process**: window lifecycle, OS integration, secure storage access, IPC broker.
- **Electron renderer**: React + TypeScript UI. It holds no secrets and makes no provider calls.
- **Background worker process**: runs long jobs (generation, download, render) outside the UI. It reports progress over IPC and can be stopped and resumed.
- **SQLite**: projects, scenes, assets, jobs, cost records, cast and places.
- **FFmpeg**: local rendering, captions burn-in, audio mixing, export.
- **Provider interfaces**: one interface per capability (LLM, TTS, image, stock footage, music/SFX). Concrete providers are plugins behind the interface. The app never calls a vendor SDK outside a provider.

## Pipeline

script -> scenes -> voice -> visuals -> music/SFX -> captions -> render -> export

Each stage is a resumable job step. Each stage's output is stored as assets in SQLite and on disk.

## Non-negotiables

1. **Resumable jobs.** Job state is persisted. After a crash or restart, a job continues from the last finished step without repeating paid calls.
2. **No UI timeouts on long builds.** The UI never waits on a single blocking call. It shows progress from the worker and a build can run for as long as it needs.
3. **Per-asset provider and model recorded.** Every asset stores the provider, the exact model/version, the parameters, and the cost.
4. **Price estimate before any paid call.** An estimate is shown, and the user confirms before spend starts. Actual cost is recorded afterwards.
5. **Secrets never logged.** API keys live in OS-level secure storage, are never written to logs, the database, or error reports, and are redacted in diagnostics.
6. **UI strings in i18n files from day one.** No hard-coded user-facing text in components.

## Out of scope for now

Local GPU model inference, mobile apps, a hosted backend or accounts.
