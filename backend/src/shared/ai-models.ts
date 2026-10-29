/**
 * Registry of LLM models an admin can pick for an AI-based test (PrTestType.ai_model).
 * Server-driven so the web console dropdown, the interview agent, and the scoring service all
 * agree on one catalogue — add a model here (plus its provider key in .env) and it appears
 * everywhere. `realtime:false` would mean "scoring only" (the live interview falls back to
 * DEFAULT_REALTIME_MODEL); all current entries support the realtime loop.
 */
export interface AiModel {
  id: string; // provider model id, stored in PrTestType.ai_model
  label: string; // admin-facing name
  provider: 'openai' | 'anthropic' | 'sarvam';
  tier: 'economy' | 'premium';
  realtime: boolean; // usable as the live interview LLM (not just post-hoc scoring)
}

export const AI_MODELS: AiModel[] = [
  { id: 'gpt-4o-mini', label: 'OpenAI GPT-4o mini (fast · economical)', provider: 'openai', tier: 'economy', realtime: true },
  { id: 'gpt-4o', label: 'OpenAI GPT-4o (premium)', provider: 'openai', tier: 'premium', realtime: true },
  { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5 (fast · economical)', provider: 'anthropic', tier: 'economy', realtime: true },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (premium)', provider: 'anthropic', tier: 'premium', realtime: true },
  // Batch F — Sarvam's Indian-language model (OpenAI-compatible API at api.sarvam.ai/v1; needs SARVAM_API_KEY).
  { id: 'sarvam-105b', label: 'Sarvam 105B (Indian languages · economical)', provider: 'sarvam', tier: 'economy', realtime: true },
];

/** OpenAI-compatible base URL for Sarvam's chat completions (Batch F). */
export const SARVAM_OPENAI_BASE_URL = 'https://api.sarvam.ai/v1';

export const DEFAULT_AI_MODEL = 'gpt-4o-mini';
export const DEFAULT_REALTIME_MODEL = 'gpt-4o-mini';

export function getAiModel(id: string | null | undefined): AiModel | undefined {
  return AI_MODELS.find((m) => m.id === id);
}
