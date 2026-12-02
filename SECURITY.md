# Security model

Lowend AI Video is a local desktop app that runs model downloads, media tools and optional
Python engines. The renderer is treated as untrusted: it can be compromised by a malicious model
metadata file, pasted content or a future web dependency.

## Process boundaries

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`.
- No remote module and no `nodeIntegrationInWorker` / `nodeIntegrationInSubFrames`.
- The preload exposes only named, typed API methods from `src/shared/types.ts`; it never exposes
  `ipcRenderer`, `require`, `process` or raw channel access.
- The renderer cannot read the database, secrets, filesystem or child processes directly.

## IPC

- Every invoke channel is registered through `electron/ipc-guard.ts`.
- `electron/ipc-schemas.ts` contains a zod schema for every channel; an unregistered channel is
  rejected and a malformed payload is rejected before the handler runs.
- The sender must be the app's main frame and the expected app origin.
- `src/core/security/path-policy.ts` resolves and canonicalizes every path-looking IPC value,
  rejects relative/UNC/device paths, and requires the result to be inside trusted roots or a file
  approved through a native dialog. Path traversal and symlink escapes are rejected.
- `settings:update` is schema/path checked like every other channel. Native dialogs approve new
  output, model, data-root, logo and Whisper paths.

## Web content

- The renderer has a strict CSP (meta tag and response header): no inline scripts, no objects,
  no frames, no remote scripts/images, and only local IPC/HMR connections.
- Navigation to anything except the app URL is blocked. External links are opened in the default
  browser only for an HTTPS host on a short allowlist.
- All permission requests are denied. The app does not request camera, microphone, geolocation or
  notification permissions.

## Secrets

- API keys and the Hugging Face token are stored only through Electron `safeStorage`
  (`SecretStore`). Plaintext never goes to disk.
- Logs and startup error dialogs pass through `redactSecrets` (OpenAI/Anthropic, Replicate,
  ElevenLabs, Hugging Face, xAI, Groq, Google and Bearer tokens, plus each literal key just added).
- Worker keys live in memory only and are pushed over the supervised IPC channel.

## Downloads and installs

- Catalog files with a SHA-256 are verified before use. Official Python embeddable builds are pinned
  to python.org URLs and SHA-256 values. Python packages come from checked-in `--require-hashes`
  lock files and are installed into per-engine venvs without elevated rights.
- Model downloads use resumable HTTPS requests. Broken or checksum-mismatched downloads are
  discarded and reported.

## Packaging and fuses

`electron-builder.yml` enables ASAR and these Electron fuses:

- `RunAsNode`: disabled
- `EnableNodeOptionsEnvironmentVariable`: disabled
- `EnableNodeCliInspectArguments`: disabled
- `EnableEmbeddedAsarIntegrityValidation`: enabled
- `OnlyLoadAppFromAsar`: enabled
- `EnableCookieEncryption`: enabled

The job worker uses Electron's `utilityProcess`, not `ELECTRON_RUN_AS_NODE`, so disabling
`RunAsNode` does not break the worker. `scripts/check-fuses.mjs` verifies the packaged executable
and `scripts/package.mjs` fails the release if any fuse is wrong.

## Windows code signing

Release builds must be signed so SmartScreen and Smart App Control trust the installer:

```powershell
$env:CSC_LINK = "C:\path\to\certificate.pfx"   # or a base64-encoded PFX secret
$env:CSC_KEY_PASSWORD = "..."
npm run package
```

`scripts/package.mjs` refuses to build without `CSC_LINK` / `WIN_CSC_LINK` unless
`LOWEND_ALLOW_UNSIGNED=1` is set for a local test build. `signingHashAlgorithms` is SHA-256 and
`verifyUpdateCodeSignature` is enabled. Debug symbols are not included in the installer.

## Updates

The app currently has no auto-updater. Any future updater must use `src/core/security/release-policy.ts`:
HTTPS only, exact pinned origin, signed releases, SHA-256 verified artifacts, and no downgrade or
same-version installs.

## Dependency hygiene

- `package-lock.json` is committed; CI uses `npm ci`.
- CI runs `npm run audit:prod` (production dependencies only), lint, typecheck, tests and build.
- `npm run sbom` writes a CycloneDX SBOM.
- `npm run licenses` summarizes production licenses.

Some advisories are dev-tool only (for example the current Vitest/tinypool chain). Production
dependencies are required to be audit-clean at high/critical severity.

## Reporting

Please report security issues privately to the project maintainers rather than opening a public
issue with exploit details. Include the app version, platform and reproduction steps.
