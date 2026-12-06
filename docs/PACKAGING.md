# Windows packaging and release

## Installer

- electron-builder, NSIS, per-user install (`perMachine: false`), no elevation (`allowElevation: false`).
- Program files are installed under `%LOCALAPPDATA%\Programs` and remain read-only.
- All writable state lives in the data root (Step 12A): `%LOCALAPPDATA%\Lowend AI Video` by default, or
  the portable/env/saved pointer path shown in Setup Center.
- Build with `npm run package`. It refuses unsigned releases unless `LOWEND_ALLOW_UNSIGNED=1`.
- Set `CSC_LINK` and `CSC_KEY_PASSWORD` (or `WIN_CSC_LINK`) to the supplied certificate. The script
  verifies Authenticode on the app exe and installer and then checks every Electron fuse.

## Cache versions and updates

- Cache folders named `vX.Y.Z` are removed at startup when they are not the running version.
- Any updater must use `src/core/security/release-policy.ts`: HTTPS, exact pinned origin, signed
  artifact, SHA-256 match, no downgrade, and `assertMinimumVersion` before offering an update.
- The app does not ship an active updater yet; the policy and minimum-version gate are ready.

## Microsoft Defender false-positive review

1. Build and sign the final installer; keep the certificate thumbprint and SHA-256.
2. Submit the installer to Microsoft’s WDSI false-positive portal:
   https://www.microsoft.com/en-us/wdsi/filesubmission
3. Choose “Software developer” and “Incorrectly detected as malware”.
4. Attach the signed installer, describe the app (Electron desktop video editor), and include the
   signing certificate subject and download/release URL.
5. Keep the detection name and submission ID with the release notes. Re-submit after major binary or
   packaging changes.

## macOS (later)

- Build signed/notarized macOS artifacts in a separate CI job, use a Developer ID certificate, enable
  hardened runtime, and notarize with `notarytool`; staple the ticket. Not part of this Windows step.

## Crash reports

Crash reports are opt-in in Settings → Backup → “Keep opt-in local crash reports”. Electron’s crash
reporter is started only when this setting is on, `uploadToServer` is false, and dumps stay local.
