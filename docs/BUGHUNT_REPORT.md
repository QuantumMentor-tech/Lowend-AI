# Bughunt Report

- **Branch**: `bughunt`
- **Date**: 2026-12-13
- **Environment**: Windows, Node `v26.12.1`, npm `11.20.0`, Electron `v24.22.2`
- **Phase 0 Baseline**: `typecheck` PASS (0 errors), `lint` PASS (0 errors, 4 warnings), `build` PASS, `vitest` 103 passed / 2 failed / 1 skipped (989/993 tests passed).
- **Phase 1 Automated Sweep**:
  - `npm run audit:prod`: 0 high/critical vulnerabilities.
  - `npm run licenses`: 66 production packages scanned (59 MIT, 2 ISC, 1 BSD-3-Clause, 1 MIT/GPL-3.0-or-later, 1 MIT/Zlib, 1 BlueOak-1.0.0, 1 UNLICENSED root/internal).
  - Static scan: 0 `eval`/`new Function`, 0 `dangerouslySetInnerHTML`/`innerHTML`, 0 `shell: true`/`execSync`, 0 secret leaks, 0 `console.log`, 0 `@ts-ignore`/`: any`, 0 circular imports, 0 sync fs calls in `electron/main.ts`, 10/10 JSON data files valid, Sora/Videos API strictly blocked (`src/core/providers/blocked.ts`).
  - Catalog URL `HEAD` link check (`scripts/check-catalog-links.mjs`): 37/37 URLs passed, 0 broken.
- **Phase 3 Dynamic Checks**: `npm run test:worker` PASS (10/10 steps done, 10/10 cache hits on second run).

## Confirmed Bugs

| ID | Category | Severity | Location (file:function) | Description | Reproduction | Root cause | Status (fixed / needs decision / wont-fix) | Commit | Regression test |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BUG-001 | Data & Storage / Security | P2 | `tests/core/security.test.ts:tempRoot` | `PathPolicy.assertAllowed` failed equality check on Windows user profiles with spaces (`ZMCOMP~1` vs `ZM COMPUTERS`). | `npx vitest run tests/core/security.test.ts` on Windows user profile containing spaces. | `os.tmpdir()` returns 8.3 short name while `PathPolicy` canonicalizes via `fs.realpathSync.native`. | fixed | `306f29c` | `tests/core/security.test.ts` |
| BUG-002 | Data & Storage / Migrations | P3 | `tests/soak/soak.test.ts:232` | Clean-install soak test hardcoded `18` migrations instead of `MIGRATIONS.length` (`19`). | `npx vitest run tests/soak/soak.test.ts` | Hardcoded migration count not updated when migration 19 was added. | fixed | `ed8d60b` | `tests/soak/soak.test.ts` |
| BUG-003 | Security / Path Traversal | P1 | `src/core/security/path-policy.ts:PATH_KEYS` | IPC payload fields `outPath`, `sheetPath`, `voiceAudioPath`, and `stitchedVideoPath` were absent from `PATH_KEYS`, bypassing `assertPayloadPaths`. | Pass `{ outPath: '<outside>/leak.txt' }` to `assertPayloadPaths`. | `PATH_KEYS` only listed `outputPath`, omitting `outPath` and newer library/screening path keys. | fixed | `8b87836` | `tests/core/security.test.ts` & `tests/core/bughunt-regressions.test.ts` |
| BUG-004 | Local Model Scanner | P1 | `src/core/models/scanner.ts:walkFilesAndDiffusers,scanModelFolder` | Unwrapped `fs.readdirSync` and `fs.statSync` crashed the entire folder scan on unreadable directories (`EACCES`) or vanished/locked files; no symlink cycle guard. | Mock `fs.statSync` to throw `EACCES` on a model file during `scanModelFolder`. | Missing `try/catch` around filesystem traversal/stat calls and no visited-realpath set. | fixed | `099aec4` | `tests/core/model-scanner.test.ts` |
| BUG-005 | Download Manager | P1 | `src/core/models/downloader.ts:downloadFile` | Resuming a `.part` file when server ignores `Range` (returns `200 OK`) truncated the file (`flags: 'w'`) while keeping `entry.bytes = start`, double-counting progress; `HTTP 416` failed all retries instead of resetting `.part`. | Resume a 10-byte `.part` file against a mocked server returning `200 OK` for a 16-byte payload. | `entry.bytes` was set to `start` unconditionally instead of `append ? start : 0`, and `416` was not handled by deleting `.part`. | fixed | `ef2d980` | `tests/core/bughunt-regressions.test.ts` |
| BUG-006 | Rendering / FFmpeg | P2 | `src/core/render/compiler.ts:compileTimeline` | Odd timeline `width`/`height` (e.g. `1281x721`) was passed directly to `scale=W:H,crop=W:H,format=yuv420p`, which fails in H.264/yuv420p encoders. | Call `compileTimeline` with `width: 1281, height: 721`. | Dimensions were not clamped to even pixel counts before emitting FFmpeg filter graph. | fixed | `29b7feb` | `tests/core/bughunt-regressions.test.ts` |
| BUG-007 | Prompt Compiler | P2 | `src/core/compiler/compiler.ts:priorityForEntity,compileScenePrompt` | Silent background characters received the exact same sort priority as speaking characters, allowing them to evict speaking characters on reference overflow. | Compile a scene with `@bystander` (silent) before `@hero` (speaking) and `maxTotalRefs: 1`. | Both branches of `priorityForEntity` returned `'speaking_character'` with no tie-breaker for speaking characters. | fixed | `7d9b1ce` | `tests/core/bughunt-regressions.test.ts` |
| BUG-008 | Security / SSRF | P1 | `electron/ipc-schemas.ts:urlValue`, `src/core/settings/schema.ts:normalizeHttpUrl` | `urlValue` allowed plain `http://` link-local metadata IPs (`169.254.169.254`) and embedded credentials (`user:pass@`); `normalizeHttpUrl` also allowed credentials in URLs. | Parse `http://169.254.169.254/latest/meta-data/` or `https://user:secret@example.com/model.bin` with `IPC_SCHEMAS[CH.modelsCheckUrl]`. | Regex check `/^https?:\/\//i` did not inspect hostname, credentials, or link-local ranges. | fixed | `50eaab1` | `tests/core/security.test.ts` & `tests/core/bughunt-regressions.test.ts` |

## Suspicions & Areas Still Under-Tested (Not Claimed Bug-Free)

- **Empty catch in C# Windows Job Object helper** (`src/core/process/job-object.ts:81`): best-effort log file write inside helper swallows IO error; low risk, intentionally silent so logging failures never kill the Job Object helper.
- **Provider `429 Retry-After` header**: `ProviderRouter` uses deterministic exponential backoff (`retryDelay`) rather than parsing HTTP `Retry-After` response headers; works with backoff but could be improved if providers require exact `Retry-After` delays.
- **Not executed in this automated run**:
  - Full Playwright Electron GUI E2E (`npm run test:e2e`) and multi-theme visual regression screenshots at 1280/1024/800px.
  - Multi-hour live soak test with real FFmpeg encodes, real Vulkan/ComfyUI/Ollama engines, and live paid cloud provider calls.
  - Clean Windows VM NSIS install/uninstall/upgrade/Defender SmartScreen verification.
