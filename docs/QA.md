# QA checklist

## Profiles

- **CPU-only VM**: no NVIDIA driver; expect Cloud-only or CPU tier, Kokoro/whisper CPU paths, FFmpeg CPU
  rendering, and “Local” mode disabled. Run `npm run test:e2e` with an isolated user-data folder.
- **GPU profile**: supported NVIDIA driver and 4/8/16 GB VRAM; expect the matching Local tier, ComfyUI
  auto-start when configured, and GPU/CPU encoder fallback.
- Optional override for deterministic tests: `LOWEND_GPU_TIER=cpu|gpu4|gpu8|gpu16`.

## Acceptance checklist

- [ ] Fresh install: per-user installer, no admin prompt, app launches; Setup Center shows data root,
      hardware, and a green worker pill.
- [ ] Resume after kill: start a build or model download, force-kill the main process, relaunch; the job
      resumes from the persisted queue/`.part` and finishes.
- [ ] Broken model link: HEAD fails with the exact reason; “Report broken link” copies item id + URL.
- [ ] No internet: local models, Kokoro/whisper, FFmpeg export and settings work; cloud actions fail
      with a clear provider message and failover is offered.
- [ ] Low disk: download is refused before writing; Storage shows usage, cache cap and Clean cache.
- [ ] Orphan test: kill the app with a running engine; no ComfyUI/Ollama/worker/FFmpeg remains.
- [ ] Corrupt model: Model Doctor renames the damaged file and queues a re-download.
- [ ] Settings/Backup: export has no API keys; import validates; crash reports stay off unless opted in.
- [ ] Guide: every sidebar topic is searchable and opens the matching article.
- [ ] Licences: the Settings licence screen lists bundled libraries and every catalog model.

## Commands

```bash
npm run verify
npm run test:worker
npm run test:e2e
npm run package        # signed release only
```
