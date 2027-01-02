// What a known AI service needs that the OpenAI-compatible request does not say by itself: request
// changes its endpoint needs whatever the model, and how each model's reasoning is turned off.
// A model these rules do not know is sent as it is.
import type { AiProvider } from './plugin-api';

/** The services a person can pick on the pod's settings page, with the models suggested for each: small ones, which are enough for this work. */
export const AI_PROVIDERS: readonly AiProvider[] = [
  {
    id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', chatModel: 'claude-sonnet-5-5', relevanceModel: 'claude-haiku-5-5', listsModels: true,
    keyUrl: 'https://platform.claude.com/keys/api-keys', termsUrl: 'https://www.anthropic.com/legal/commercial-terms', pricingUrl: 'https://platform.claude.com/docs/en/about-claude/pricing',
  },
  {
    id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', chatModel: 'gpt-6-luna', relevanceModel: 'gpt-6-luna', listsModels: true,
    keyUrl: 'https://platform.openai.com/api-keys', termsUrl: 'https://openai.com/policies/terms-of-use/', pricingUrl: 'https://openai.com/business/pricing/',
  },
  {
    id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', chatModel: 'anthropic/claude-sonnet-5.5', relevanceModel: 'anthropic/claude-haiku-5.5', listsModels: true,
    keyUrl: 'https://openrouter.ai/keys', termsUrl: 'https://openrouter.ai/terms', pricingUrl: 'https://openrouter.ai/models',
  },
  {
    id: 'gemini', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', chatModel: 'gemini-4-hydrogen', relevanceModel: 'gemini-3.5-flash-lite', listsModels: true,
    keyUrl: 'https://aistudio.google.com/apikey', termsUrl: 'https://aistudio.google.com/docs/terms', pricingUrl: 'https://aistudio.google.com/docs/pricing',
  },
  {
    id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', chatModel: 'mistral-small-latest', relevanceModel: 'mistral-small-latest', listsModels: true,
    keyUrl: 'https://console.mistral.ai/api-keys', termsUrl: 'https://legal.mistral.ai/terms/get-started/', pricingUrl: 'https://mistral.ai/pricing/',
  },
  {
    id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', listsModels: true,
    keyUrl: 'https://console.groq.com/keys', termsUrl: 'https://groq.com/terms-of-use', pricingUrl: 'https://console.groq.com/docs/models',
  },
  {
    id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', chatModel: 'deepseek-flash', relevanceModel: 'deepseek-flash', listsModels: true,
    keyUrl: 'https://platform.deepseek.com/api_keys', termsUrl: 'https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html', pricingUrl: 'https://api-docs.deepseek.com/quick_start/pricing',
  },
  // Models that run on this computer: no key, and the first request waits while the model loads.
  // One model for both lanes, so only one is held in memory; it needs about 32 GB of memory.
  {
    id: 'ollama', name: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', chatModel: 'qwen3.8:27b', relevanceModel: 'qwen3.8:27b', listsModels: true,
    local: true, setupUrl: 'https://ollama.com/download', keyUrl: null, termsUrl: null, pricingUrl: null,
  },
  {
    id: 'lmstudio', name: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1', chatModel: 'qwen/qwen3.8-27b', relevanceModel: 'qwen/qwen3.8-27b', listsModels: true,
    local: true, setupUrl: 'https://lmstudio.ai/download', keyUrl: null, termsUrl: null, pricingUrl: null,
  },
  { id: 'other', name: 'Other', baseUrl: null, listsModels: true, keyUrl: null, termsUrl: null, pricingUrl: null },
];

/** Large, expensive models that this work does not need: left out of the lists a person picks from, and still accepted when typed. */
export const LARGE_MODEL = /claude-(opus|fable)|^(openai\/)?gpt-.*(astra|-pro)|^(google\/)?gemini-.*-pro|mistral-large/;

/** A model a program on this computer lists but runs on its maker's servers, by its name. The site has the same rule (lib/ai-words.ts). */
export const CLOUD_MODEL = /[:-]cloud$/;

export interface Reasoning {
  /** Merged into the body of a call that does not ask for thinking. */
  off?: Record<string, unknown>;
  /** Added to every token limit, for a model whose reasoning cannot be turned off. */
  headroomTokens?: number;
}

const ANTHROPIC = 'https://api.anthropic.com';
const OPENAI = 'https://api.openai.com';
const OPENROUTER = 'https://openrouter.ai';
const DEEPSEEK = 'https://api.deepseek.com';
const LOOPBACK_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/;

/** Where the endpoint lists its models: this one sends a short page unless asked for more. */
export function modelsPath(origin: string): string {
  return origin === ANTHROPIC ? '/models?limit=1000' : '/models';
}

/** Request changes an endpoint needs whatever the model: these refuse temperature and top_p with a 400, OpenAI's for models that reason. */
export function endpointQuirks(origin: string): string[] {
  return origin === ANTHROPIC || origin === OPENAI ? ['no-sampling'] : [];
}

/** The OpenAI models whose reasoning can be turned off; the others answer the switch with a 400. */
const GPT_SWITCH = /^gpt-(6-(luna|sol)|6\.1-terra(?!-pro))/;

/** DeepSeek's chat models think by default and take the switch; the reasoner is picked for its thinking, so it keeps it and gets headroom. */
const DEEPSEEK_SWITCH = /^deepseek-(?!reasoner)/;

/**
 * Many models reason before every answer and the reasoning shares the answer's token limit, so a
 * short call comes back empty. The way to turn it off differs by model; a model with none, or one
 * these rules do not know, gets headroom instead: it raises a limit and costs nothing when unused.
 */
export function reasoningFor(origin: string, model: string): Reasoning {
  // A local reasoning model thinks inside max_tokens, and the connection test checks only the status.
  if (LOOPBACK_ORIGIN.test(origin)) return { headroomTokens: 1024 };
  // Haiku reasons by default here too, and OpenRouter has its own switch. Sonnet and Opus refuse the switch with a 400.
  if (origin === OPENROUTER && /^anthropic\/claude-haiku-/.test(model)) return { off: { reasoning: { enabled: false } } };
  // At its usual effort Sonnet spends a whole topic call (600 tokens) reasoning; at low it answers short calls at once.
  if (origin === OPENROUTER && /^anthropic\/claude-sonnet-5\.5/.test(model)) return { off: { reasoning: { effort: 'low' } }, headroomTokens: 2048 };
  if (GPT_SWITCH.test(origin === OPENAI ? model : origin === OPENROUTER ? model.replace(/^openai\//, '') : '')) return { off: { reasoning_effort: 'none' } };
  if (origin === ANTHROPIC && /^claude-haiku-/.test(model)) return { off: { thinking: { type: 'disabled' } } };
  if (origin === ANTHROPIC && /^claude-sonnet-5-5/.test(model)) return { off: { thinking: { type: 'between_tools' } } };
  if (origin === DEEPSEEK && DEEPSEEK_SWITCH.test(model)) return { off: { thinking: { type: 'disabled' } } };
  return { headroomTokens: 2048 };
}
