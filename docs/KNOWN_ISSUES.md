# Known Issues

Date: 2026-12-11
Status: Open items identified during the Step 30 re-audit and full test suite run.

| # | Issue | Severity | Workaround | Owner |
|---|---|---|---|---|
| 1 | **`tests/core/security.test.ts:42` fails on Windows 8.3 short `TMP` paths** (`os.tmpdir()` returns `ZMCOMP~1` while `PathPolicy.assertAllowed` resolves `fs.realpathSync` to `ZM COMPUTERS`). | **Medium** | Set `TEMP` and `TMP` to a path without spaces (or use `fs.realpathSync` on `inside` in the test assertion). | Core / Security |
| 2 | **Pre-call cost estimates missing on Voice Studio & Character portrait calls, and per-asset cost not persisted** on `visual_assets` / narration segments. | **Medium** | Check the project Cost Ledger (`LedgerPage`) and Build pre-flight before running large batches. | Core / Costs |
| 3 | **Cloud music/SFX generation adapters unimplemented** (`replicate/musicgen` and `replicate/audiogen-sfx` are `enabled: false` in `resources/catalog.json`). | **Medium** | Use the built-in music library, imported `.mp3`/`.wav` files, or local ComfyUI ACE-Step music generation. | Providers / Audio |
| 4 | **Worker receives all saved provider keys (`ai.allKeys`)** rather than only keys required by the queued job, and `SetupPills` / `DemoJobPanel` still contain minor developer wording. | **Low** | Keys stay in memory only and are never written to SQLite/job params; use Settings → Error Report redaction when sharing logs. | Electron / Security |
| 5 | **Remaining literal UI strings in `.tsx` files** not yet extracted into `src/renderer/i18n/en.json` (plus non-English locale files). | **Low** | English ships complete in the UI; add locale JSON files under `src/renderer/i18n/` when translating. | Renderer / i18n |
| 6 | **Code-signing certificate & live external engine CI runs** (`WINDOWS_CSC_LINK`, live ComfyUI/Ollama/llama.cpp/FFmpeg, and `LOWEND_REAL_E2E=1` paid runs) are not executed in headless CI. | **Medium** | Set `LOWEND_ALLOW_UNSIGNED=1` for local unsigned packaging and `LOWEND_REAL_E2E=1` with configured API keys for live spending-capped E2E verification. | Release / QA |
| 7 | **Minor internal duplications & legacy docs:** `resources/model_catalog.json` vs `_v2.json`, two hook scorers (`core/hooks/analyze.ts` vs `core/ai/hookDoctor.ts`), two audio-mix chains in `core/render/compiler.ts`, and mojibake in older `docs/PROGRESS.md` headings. | **Low** | Runtime uses `model_catalog_v2.json`; keep both catalogs synchronized when editing model entries. | Maintainers |
