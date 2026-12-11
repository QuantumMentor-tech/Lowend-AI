# Microsoft Defender & SmartScreen Submission Checklist

Use this checklist for every signed Windows release (`Lowend AI Video-<version>-setup.exe`).

## 1. Pre-Submission Verification

- [ ] Build was produced in CI (`.github/workflows/release.yml`) from a tagged commit with `npm ci` and `npm run verify` passing.
- [ ] Code signing succeeded with your EV or OV Authenticode certificate (`CSC_LINK` / `CSC_KEY_PASSWORD`) and SHA-256 timestamping.
- [ ] `Get-AuthenticodeSignature` reports `Status: Valid` for both `Lowend AI Video.exe` and `Lowend AI Video-<version>-setup.exe`.
- [ ] Electron fuses passed (`scripts/check-fuses.mjs`).
- [ ] `release/SHA256SUMS.txt` and `release/sbom.json` are archived with the release.

## 2. Microsoft Security Intelligence (WDSI) Submission

- [ ] Open https://www.microsoft.com/en-us/wdsi/filesubmission
- [ ] Sign in with your Microsoft developer/partner account (preferred for faster triage).
- [ ] Select **Software developer** -> **Incorrectly detected as malware**.
- [ ] Upload `Lowend AI Video-<version>-setup.exe` (and/or `Lowend AI Video.exe` if flagged separately).
- [ ] Fill in:
  - **Product**: Microsoft Defender Antivirus / Microsoft Defender SmartScreen
  - **Detection name**: exact threat name shown in Windows Security (or `SmartScreen Unknown Publisher` if reputation warning).
  - **Application description**: Electron desktop AI video creation studio (TypeScript/React UI, Node.js worker, optional local FFmpeg/Python/llama.cpp/stable-diffusion.cpp engines).
  - **Certificate details**: Subject CN, Thumbprint, and SHA-256 from `SHA256SUMS.txt`.
  - **Official download URL**: GitHub Releases / canonical HTTPS origin.
- [ ] Record the WDSI Submission ID in the release notes.

## 3. Verification After Clearing

- [ ] Run `mpcmdrun.exe -SignatureUpdate` on a clean Windows VM.
- [ ] Download the installer over HTTPS in Microsoft Edge and verify SmartScreen and Defender allow execution without warnings.
