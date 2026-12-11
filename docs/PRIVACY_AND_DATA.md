# Privacy and Local Data Policy

> **Note:** The in-app Terms of Service and Privacy Policy (`src/renderer/pages/LegalPages.tsx`) are placeholders to be replaced after legal review.

## Local-First Principle

All user data stays on your PC by default:
- Projects, scripts, story bibles, novels, scene breakdowns, consistency libraries, voice samples, and rendered videos are stored locally under your configured `dataRoot` / `outputDir`.
- Settings, cost ledgers, and SQLite databases are stored locally.
- The application collects **no** telemetry, analytics, or behavioral tracking. Crash reports (if enabled) are local-only.
- API keys are encrypted locally using OS-level `safeStorage` (Windows DPAPI) and are never included in exported settings bundles.

## What Leaves Your PC

Nothing leaves your PC except explicit network requests to services you choose to connect or use:
1. **Configured Cloud Providers** (e.g., OpenAI, Google Gemini, Anthropic, ElevenLabs, Runway, Kling, Luma): when you run a cloud generation job or test a key, only the prompt, selected reference assets, and that provider's API key are sent directly to that provider's API endpoint.
2. **Model Downloads** (e.g., Hugging Face / Ollama / GitHub releases): when you explicitly download a local model or engine, the app fetches the model weights/archive from the catalog source URL.

## Voice Cloning & Consent

- First-run voice cloning consent is required before creating or running voice-cloning jobs (`settings.voiceCloningConsent`).
- A per-use consent confirmation checkbox is required before cloning or generating custom voice samples.

## AI-Content Disclosure & Attribution

- Export screens include a YouTube AI-content disclosure reminder with one-click copyable disclosure text.
- Stock media and third-party music attribution can be exported to `ATTRIBUTION.txt` directly from the export/screening UIs.
