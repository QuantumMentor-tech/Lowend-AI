import type { ProviderErrorCode } from '../providers/errors';

export interface TroubleshootingRow {
  code: ProviderErrorCode | 'ENOENT' | 'ENOSPC' | 'VULKAN_UNAVAILABLE';
  title: string;
  symptom: string;
  fix: string;
}

/**
 * Troubleshooting table fed by real ProviderErrorCode values and local engine error codes.
 */
export const TROUBLESHOOTING_ROWS: readonly TroubleshootingRow[] = [
  {
    code: 'auth',
    title: 'Authentication failed (401 / 403)',
    symptom: 'Provider rejected your API key or token.',
    fix: 'Open Settings -> API Keys, verify the key has no trailing spaces, and run Test Connection.',
  },
  {
    code: 'quota',
    title: 'Billing or quota exhausted (402)',
    symptom: 'Provider account has no remaining credits or reached its hard spend cap.',
    fix: 'Top up credits on the provider dashboard or switch to Local / Free mode in Setup.',
  },
  {
    code: 'rate_limit',
    title: 'Rate limited (429)',
    symptom: 'Too many concurrent requests sent to the provider.',
    fix: 'Wait 30–60 seconds; the job engine automatically retries with backoff and failover.',
  },
  {
    code: 'content_policy',
    title: 'Content policy rejection',
    symptom: 'Prompt referenced a real person, copyrighted character, or restricted term.',
    fix: 'Use original fictional descriptions and check the Content Guard banner before submitting.',
  },
  {
    code: 'timeout',
    title: 'Request timed out',
    symptom: 'Local engine or remote API took longer than the configured timeout.',
    fix: 'Lower resolution/frame count for local runs or increase timeout in Settings -> Images/Video.',
  },
  {
    code: 'network',
    title: 'Network unreachable / offline',
    symptom: 'Cannot reach cloud provider or model download host.',
    fix: 'Check internet/VPN/firewall, or run in Local mode with already-downloaded models.',
  },
  {
    code: 'bad_request',
    title: 'Invalid model parameters (400)',
    symptom: 'Duration, aspect ratio, or reference count exceeded what the selected model supports.',
    fix: 'Use the Prompt Compiler Preflight screen to trim references or switch frame mode.',
  },
  {
    code: 'server',
    title: 'Provider server error (5xx)',
    symptom: 'Temporary upstream outage at the cloud provider.',
    fix: 'Retry in a few minutes or enable provider failover in your route settings.',
  },
  {
    code: 'unsupported',
    title: 'Unsupported model or endpoint (404)',
    symptom: 'Model ID or architecture is not supported by the chosen backend.',
    fix: 'Verify the model in Models / Scanner and check the architecture allow-list.',
  },
  {
    code: 'config',
    title: 'Missing configuration',
    symptom: 'Required binary path (FFmpeg, Whisper, ComfyUI) or API key is not set.',
    fix: 'Open Setup Center and run the missing component check or browse to the binary.',
  },
  {
    code: 'canceled',
    title: 'Job canceled by user',
    symptom: 'Build or generation stopped mid-run.',
    fix: 'Resume from the last completed checkpoint in Jobs or Rebuild Changed Scenes.',
  },
  {
    code: 'unknown',
    title: 'Unexpected error',
    symptom: 'Unclassified error from a plugin, script, or subprocess.',
    fix: 'Click Feedback in the top bar and attach the redacted diagnostics zip.',
  },
  {
    code: 'ENOENT',
    title: 'File or executable not found',
    symptom: 'Referenced asset, model file, or FFmpeg binary is missing on disk.',
    fix: 'Re-link the file or re-scan your external models folder in Models.',
  },
  {
    code: 'ENOSPC',
    title: 'Disk full',
    symptom: 'Not enough free disk space for renders, cache, or model downloads.',
    fix: 'Clear old cache in Settings -> Storage or move the data folder to another drive.',
  },
  {
    code: 'VULKAN_UNAVAILABLE',
    title: 'Vulkan GPU unavailable',
    symptom: 'No compatible Vulkan driver/GPU detected for Tier 1 local acceleration.',
    fix: 'Update GPU drivers or let the Tier Router automatically fall back to Tier 2 (CPU) or Tier 3 (Cloud).',
  },
];
