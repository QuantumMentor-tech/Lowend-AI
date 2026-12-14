# Bughunt Progress

- **Current Phase**: Phase 5 — Final Verification & Report
- **Branch**: `bughunt`
- **Last Updated**: 2026-12-13

## Completed Phases / Modules
- [x] Phase 0: Baseline (`typecheck`, `lint`, `build`, full Vitest suite)
- [x] Phase 1: Automated Sweep (audit, licences, secret/static scan, JSON validation, 37/37 catalog HEAD link check)
- [x] Phase 2: Category-by-Category Review (Security/PathPolicy/SSRF, Data/Migrations, Download Manager, Model Scanner, Prompt Compiler, FFmpeg Compiler, License Verify, Job Engine, ProcessSupervisor)
- [x] Phase 3: Dynamic Worker Smoke (`npm run test:worker`)
- [x] Phase 4: Fixed 8 confirmed bugs (4 P1, 3 P2, 1 P3), one atomic commit per fix with regression tests
- [x] Phase 5: Updated `docs/BUGHUNT_REPORT.md` and running final full verification

## Confirmed & Fixed Bugs
- `BUG-001` (P2): `306f29c` — Windows 8.3 short-path canonicalization in `tests/core/security.test.ts`
- `BUG-002` (P3): `ed8d60b` — Assert `MIGRATIONS.length` in `tests/soak/soak.test.ts`
- `BUG-003` (P1): `8b87836` — Add `outPath`/`sheetPath`/`voiceAudioPath`/`stitchedVideoPath` to `PathPolicy` `PATH_KEYS`
- `BUG-004` (P1): `099aec4` — Resilient unreadable dir/file & symlink cycle handling in `scanModelFolder`
- `BUG-005` (P1): `ef2d980` — Reset `entry.bytes` on non-Range `200 OK` and recover from `HTTP 416` in `downloadFile`
- `BUG-006` (P2): `29b7feb` — Clamp odd timeline dimensions to even pixels for `yuv420p` in `compileTimeline`
- `BUG-007` (P2): `7d9b1ce` — Prioritize speaking characters over silent characters on reference overflow in `compileScenePrompt`
- `BUG-008` (P1): `50eaab1` — Block link-local SSRF (`169.254.*`) and embedded URL credentials in IPC & settings

## Next Action
- Complete Phase 5 full verification (`typecheck`, `lint`, `build`, full `vitest` suite) and present final report.
