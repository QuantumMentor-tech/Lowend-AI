# Maintenance & Release Checklist

Because provider video/image APIs, rate limits, and model IDs change frequently, run these scheduled and pre-release checks consistently.

## 1. Weekly Automated Maintenance (CI)

Configured in `.github/workflows/weekly-catalog-maintenance.yml` and `.github/workflows/security.yml`:
- [ ] **Model URL Link Checker (`scripts/check-catalog-links.mjs`)**: runs `HEAD` requests (with `GET` range fallback) against every URL in `resources/model_catalog_v2.json`, `resources/model_catalog.json`, `resources/catalog.json`, and `resources/video_model_capabilities.json`.
- [ ] **Provider Model List & Deprecation Watch (`scripts/check-provider-deprecations.mjs`)**: checks Gemini, OpenAI, Anthropic, and ElevenLabs model/deprecation pages and diffs vendor docs against `resources/video_model_capabilities.json`. Opens a GitHub Issue automatically on drift.
- [ ] **Dependency & Licence Scan**: runs `npm run audit:prod`, `npm run licenses`, and `npm run sbom`.

## 2. Manual Triage When an Issue Opens

- [ ] Replace or remove any retired model IDs in `resources/model_catalog_v2.json` and `resources/video_model_capabilities.json`.
- [ ] Update `limits` (`maxSeconds`, `maxResolution`, `aspects`, `maxTotalRefs`) if vendor docs changed.
- [ ] Publish an updated signed remote catalog (`src/core/release/remote-catalog.ts`) so existing installs pick up fixes without waiting for an installer update.

## 3. Release Checklist (Per Release Tag `vX.Y.Z`)

- [ ] Bump `version` in `package.json` and add an entry to `RELEASE_NOTES` (`src/core/beta/feedback.ts`).
- [ ] Run `npm run verify` (`typecheck`, `lint`, `test`, `build`) locally or in CI.
- [ ] Regenerate `resources/THIRD_PARTY_NOTICES.txt` via `node scripts/generate-notices.mjs`.
- [ ] Trigger `.github/workflows/release.yml` (tag `vX.Y.Z`) to produce the signed per-user Windows NSIS installer, `SHA256SUMS.txt`, and `release/sbom.json`.
- [ ] Verify Authenticode signature and Electron fuses (`scripts/check-fuses.mjs`).
- [ ] Submit new signed installer to Microsoft Defender WDSI (`docs/DEFENDER_SUBMISSION.md`).
- [ ] For macOS releases, follow `docs/MAC_BUILD_AND_NOTARIZATION.md`.
- [ ] Update the signed update manifest (`minAppVersion` + Ed25519 signature) and verify rollback state.
