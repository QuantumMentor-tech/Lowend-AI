# macOS Build & Notarization Checklist

Separate checklist for macOS builds (not run on Windows CI).

## 1. Certificates & Secrets

- [ ] Obtain an **Apple Developer ID Application** certificate (`.p12`) from developer.apple.com.
- [ ] Export `.p12` with a strong password and store in CI secrets (`MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`).
- [ ] Create an App-Specific Password (or App Store Connect API key) for `notarytool` (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`).

## 2. Hardened Runtime & Entitlements

- [ ] Create `build/entitlements.mac.plist` with only required hardened-runtime entitlements:
  - `com.apple.security.cs.allow-jit` (if V8/WASM JIT required)
  - `com.apple.security.cs.allow-unsigned-executable-memory` (Electron/V8)
  - `com.apple.security.cs.disable-library-validation` (only if loading external unsigned dylibs; prefer avoiding)
  - `com.apple.security.network.client`
- [ ] Configure `mac` target in `electron-builder.yml` (`hardenedRuntime: true`, `gatekeeperAssess: false`, `entitlements: build/entitlements.mac.plist`, `entitlementsInherit: build/entitlements.mac.plist`).

## 3. Build, Sign, Notarize, Staple

- [ ] Run on `macos-latest` runner:
  - `npm ci`
  - `npm run verify`
  - `node scripts/generate-notices.mjs`
  - `npx electron-builder --mac dmg zip --universal --publish never`
- [ ] Verify code signature:
  - `codesign --verify --deep --strict --verbose=2 "release/mac-universal/Lowend AI Video.app"`
- [ ] Submit for notarization:
  - `xcrun notarytool submit "release/Lowend AI Video-<version>-universal.dmg" --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait`
- [ ] Staple notarization ticket:
  - `xcrun stapler staple "release/Lowend AI Video-<version>-universal.dmg"`
- [ ] Verify Gatekeeper acceptance on a clean Mac:
  - `spctl --assess --type open --context context:primary-signature -v "release/Lowend AI Video-<version>-universal.dmg"`
- [ ] Generate `SHA256SUMS.txt` and upload alongside `sbom.json`.
