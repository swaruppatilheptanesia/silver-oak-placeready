/**
 * One-shot LLM call used for post-hoc JSON tasks (interview scoring, report AI summaries).
 * Provider is picked from the AI model registry; keys come from .env.
 */
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env';
import { BusinessRuleError } from './errors';
import { getAiModel, DEFAULT_AI_MODEL, SARVAM_OPENAI_BASE_URL } from './ai-models';

/** Pull the first JSON object out of an LLM reply (tolerates markdown fences / prose around it). */
export function extractJson(text: string): Record<string, unknown> {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON object in model reply');
  return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
}

/** Send one prompt that asks for JSON; returns the raw reply text. Unknown model ids use the default. */
export async function callJsonModel(modelId: string | null | undefined, prompt: string, maxTokens?: number): Promise<string> {
  const model = getAiModel(modelId) ?? getAiModel(DEFAULT_AI_MODEL)!;
  if (model.provider === 'anthropic') {
    if (!env.anthropicApiKey) throw new BusinessRuleError('ANTHROPIC_API_KEY is not configured', 'PR_AI_NOT_CONFIGURED');
    const client = new Anthropic({ apiKey: env.anthropicApiKey });
    const res = await client.messages.create({
      model: model.id,
      max_tokens: maxTokens ?? 1024,
      messages: [{ role: 'user', content: prompt }],
    });
    return res.content.map((b) => ('text' in b ? b.text : '')).join('');
  }
  if (model.provider === 'sarvam') {
    // Sarvam speaks the OpenAI chat-completions dialect. `response_format` isn't confirmed there, so the
    // prompt's "JSON only" instruction + extractJson carry the contract.
    if (!env.sarvamApiKey) throw new BusinessRuleError('SARVAM_API_KEY is not configured', 'PR_AI_NOT_CONFIGURED');
    const client = new OpenAI({ apiKey: env.sarvamApiKey, baseURL: SARVAM_OPENAI_BASE_URL });
    // Sarvam-105B is a thinking model: without this it spends the whole token budget on hidden reasoning and
    // returns an empty `content` (verified 2026-10-28). 'low' is the minimum Sarvam accepts.
    const res = await client.chat.completions.create({
      model: model.id,
      reasoning_effort: 'low',
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
      messages: [{ role: 'user', content: prompt }],
    });
    return res.choices[0]?.message?.content ?? '';
  }
  if (!env.openaiApiKey) throw new BusinessRuleError('OPENAI_API_KEY is not configured', 'PR_AI_NOT_CONFIGURED');
  const client = new OpenAI({ apiKey: env.openaiApiKey });
  const res = await client.chat.completions.create({
    model: model.id,
    ...(maxTokens ? { max_tokens: maxTokens } : {}),
    response_format: { type: 'json_object' },
    messages: [{ role: 'user', content: prompt }],
  });
  return res.choices[0]?.message?.content ?? '';
}
