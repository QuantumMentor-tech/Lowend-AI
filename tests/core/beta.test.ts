import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatBrokenLinkIssue,
  formatCapabilityMismatchIssue,
  UsageCounterStore,
  writeFeedbackBundle,
} from '../../src/core/beta';

describe('beta feedback and usage counters', () => {
  it('records usage counters only when opted in and never stores content', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-usage-'));
    const file = path.join(tmp, 'usage.json');
    let optIn = false;
    const store = new UsageCounterStore(file, () => optIn);

    const ignored = store.record({ event: 'build_started' });
    expect(ignored.buildsStarted).toBe(0);

    optIn = true;
    store.record({ event: 'build_started' });
    store.record({ event: 'build_finished' });
    const afterFail = store.record({ event: 'build_failed', category: 'rate_limit' });
    expect(afterFail.buildsStarted).toBe(1);
    expect(afterFail.buildsFinished).toBe(1);
    expect(afterFail.failuresByCategory.rate_limit).toBe(1);

    const reset = store.reset();
    expect(reset.buildsStarted).toBe(0);
    expect(reset.failuresByCategory).toEqual({});
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('writes feedback bundle with secret redaction, screenshot, and diagnostics zip', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lowend-fb-'));
    const diagZip = path.join(tmp, 'diag.zip');
    fs.writeFileSync(diagZip, 'PK-mock-zip', 'utf8');
    const feedbackDir = path.join(tmp, 'bundle');

    const res = writeFeedbackBundle({
      feedbackDir,
      message: 'Crash when using key sk-1234567890abcdef1234567890abcdef',
      appVersion: '0.2.0',
      screenshotDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      diagnosticsZipPath: diagZip,
    });

    const json = JSON.parse(fs.readFileSync(path.join(res.bundlePath, 'feedback.json'), 'utf8')) as {
      message: string;
      hasScreenshot: boolean;
      diagnosticsZip: string;
    };
    expect(json.message).not.toContain('sk-1234567890abcdef1234567890abcdef');
    expect(json.hasScreenshot).toBe(true);
    expect(json.diagnosticsZip).toBe('diag.zip');
    expect(fs.existsSync(path.join(res.bundlePath, 'screenshot.png'))).toBe(true);
    expect(fs.existsSync(path.join(res.bundlePath, 'diag.zip'))).toBe(true);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('formats ready-to-send capability mismatch and broken link issues', () => {
    const cap = formatCapabilityMismatchIssue({
      modelId: 'flux-klein-4b',
      expectedCapability: 'Image (Vulkan)',
      observedBehavior: 'Fell back to CPU unexpectedly',
      appVersion: '0.2.0',
    });
    expect(cap).toContain('Capability Mismatch Report');
    expect(cap).toContain('flux-klein-4b');

    const link = formatBrokenLinkIssue({
      modelId: 'qwen-3b',
      url: 'https://huggingface.co/bad/url',
      statusCode: 404,
      appVersion: '0.2.0',
    });
    expect(link).toContain('Broken Model / Asset Link Report');
    expect(link).toContain('404');
  });
});
