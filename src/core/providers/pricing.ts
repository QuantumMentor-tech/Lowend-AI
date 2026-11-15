// All price maths is driven by the catalog. Nothing here knows a model name.
import type { CostEstimate, Offering, Pricing } from '../../shared/providers';
import type { ProviderRequest, Usage } from './types';

/** Rough token estimate used before a call (about 4 characters per token). */
export const CHARS_PER_TOKEN = 4;

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(String(text ?? '').length / CHARS_PER_TOKEN));
}

function money(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  // Sub-cent precision matters for LLM calls.
  return Math.round(value * 1e6) / 1e6;
}

export function currencyOf(pricing: Pricing): string {
  return pricing.currency ?? 'USD';
}

/** Text that will be sent to an LLM, for token estimation. */
export function requestPromptText(request: ProviderRequest): string {
  switch (request.kind) {
    case 'llm':
      return request.messages.map((m) => m.content).join('\n');
    case 'image':
    case 'video':
    case 'music':
    case 'sfx':
      return request.prompt;
    case 'tts':
      return request.text;
    case 'stock':
      return request.query;
    default:
      return '';
  }
}

function applyMinimum(pricing: Pricing, amount: number): number {
  const min = pricing.minimum ?? 0;
  return money(Math.max(amount, min));
}

/** Estimate a call before it happens, from catalog prices only. */
export function estimateCost(offering: Offering, request: ProviderRequest): CostEstimate {
  const p = offering.pricing;
  const currency = currencyOf(p);
  const breakdown: { label: string; amount: number }[] = [];
  let amount = 0;
  let note: string | undefined;

  switch (p.unit) {
    case 'llm_tokens': {
      const inputTokens = estimateTokens(requestPromptText(request)) + 8;
      const outputTokens = request.kind === 'llm' ? (request.maxOutputTokens ?? 800) : 800;
      const input = (inputTokens / 1000) * (p.inputPer1k ?? 0);
      const output = (outputTokens / 1000) * (p.outputPer1k ?? 0);
      amount = input + output;
      breakdown.push({ label: `input ~${inputTokens} tokens`, amount: money(input) });
      breakdown.push({ label: `output ~${outputTokens} tokens`, amount: money(output) });
      note = `worst case, output capped at ${outputTokens} tokens`;
      break;
    }
    case 'image': {
      const count = request.kind === 'image' ? (request.count ?? 1) : 1;
      amount = (p.perUnit ?? 0) * count;
      breakdown.push({ label: `${count} image(s)`, amount: money(amount) });
      break;
    }
    case 'video_second':
    case 'audio_second': {
      const seconds = request.kind === 'video' || request.kind === 'music' ? request.seconds : 1;
      amount = (p.perUnit ?? 0) * Math.max(1, seconds);
      breakdown.push({ label: `${Math.max(1, seconds)} second(s)`, amount: money(amount) });
      break;
    }
    case 'tts_1k_chars': {
      const chars = request.kind === 'tts' ? request.text.length : 0;
      const units = Math.max(1, Math.ceil(chars / 1000));
      amount = (p.perUnit ?? 0) * units;
      breakdown.push({ label: `${units} × 1k characters`, amount: money(amount) });
      break;
    }
    case 'clip': {
      const count = request.kind === 'stock' ? (request.count ?? 1) : 1;
      amount = (p.perUnit ?? 0) * count;
      breakdown.push({ label: `${count} clip(s)`, amount: money(amount) });
      break;
    }
    case 'request':
    default: {
      amount = p.perUnit ?? 0;
      breakdown.push({ label: '1 request', amount: money(amount) });
      break;
    }
  }

  return { amount: applyMinimum(p, amount), currency, breakdown, note };
}

/** What the call actually cost, from the usage the provider reported. */
export function costFromUsage(offering: Offering, usage: Usage): number {
  const p = offering.pricing;
  if (p.unit === 'llm_tokens') {
    const input = ((usage.inputTokens ?? 0) / 1000) * (p.inputPer1k ?? 0);
    const output = ((usage.outputTokens ?? 0) / 1000) * (p.outputPer1k ?? 0);
    return applyMinimum(p, input + output);
  }
  if (usage.units != null) {
    return applyMinimum(p, usage.units * (p.perUnit ?? 0));
  }
  return applyMinimum(p, p.perUnit ?? 0);
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount)) return '$0.00';
  if (amount >= 1) return `$${amount.toFixed(2)}`;
  if (amount >= 0.01) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(4)}`;
}
