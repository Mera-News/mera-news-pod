import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AI_PROVIDERS, LARGE_MODEL, endpointQuirks, modelsPath, reasoningFor } from '../../src/ai-providers';

const A = 'https://api.anthropic.com';

test('each known model gets the reasoning switch it accepts, an unknown one gets headroom', () => {
  assert.deepEqual(reasoningFor(A, 'claude-haiku-5-5'), { off: { thinking: { type: 'disabled' } } });
  assert.deepEqual(reasoningFor(A, 'claude-sonnet-5-5'), { off: { thinking: { type: 'between_tools' } } });
  assert.deepEqual(reasoningFor(A, 'claude-opus-5-5'), { headroomTokens: 2048 });
  assert.deepEqual(reasoningFor('https://api.openai.com', 'gpt-6-luna'), { off: { reasoning_effort: 'none' } });
  assert.deepEqual(reasoningFor('https://api.openai.com', 'gpt-6.2-astra'), { headroomTokens: 2048 }, 'this one refuses that switch');
  assert.deepEqual(reasoningFor('https://api.groq.com', 'some-thinking-model'), { headroomTokens: 2048 });
  assert.deepEqual(endpointQuirks('https://api.openai.com'), ['no-sampling']);
  assert.deepEqual(endpointQuirks(A), ['no-sampling']);
  assert.deepEqual(endpointQuirks('http://127.0.0.1:11434'), []);
  assert.equal(modelsPath(A), '/models?limit=1000');
  assert.equal(modelsPath('http://127.0.0.1:11434'), '/models');
});

test('a suggested model that reasons by default through OpenRouter has it turned off, and one that refuses that is asked for low effort', () => {
  const O = 'https://openrouter.ai';
  assert.deepEqual(reasoningFor(O, AI_PROVIDERS.find((p) => p.id === 'openrouter')!.relevanceModel!), { off: { reasoning: { enabled: false } } });
  assert.deepEqual(reasoningFor(O, 'anthropic/claude-sonnet-5.5'), { off: { reasoning: { effort: 'low' } }, headroomTokens: 2048 });
  for (const m of ['openai/gpt-6-luna', 'openai/gpt-6.1-terra', 'openai/gpt-6-sol']) assert.deepEqual(reasoningFor(O, m), { off: { reasoning_effort: 'none' } }, m);
  for (const m of ['openai/gpt-6.1-sol', 'openai/gpt-6.1-terra-pro', 'qwen/qwen3.8-27b']) assert.deepEqual(reasoningFor(O, m), { headroomTokens: 2048 }, m);
});

test('DeepSeek through its own service gets thinking turned off; the reasoner keeps it with headroom', () => {
  const deepseek = AI_PROVIDERS.find((p) => p.id === 'deepseek')!;
  const origin = new URL(deepseek.baseUrl!).origin;
  assert.equal(origin, 'https://api.deepseek.com');
  for (const m of [deepseek.chatModel!, deepseek.relevanceModel!]) assert.deepEqual(reasoningFor(origin, m), { off: { thinking: { type: 'disabled' } } }, m);
  assert.deepEqual(reasoningFor(origin, 'deepseek-reasoner'), { headroomTokens: 2048 });
  assert.deepEqual(reasoningFor('https://openrouter.ai', 'deepseek/deepseek-flash'), { headroomTokens: 2048 }, 'another service is not asked with DeepSeek\'s switch');
});

test('every known service has an https address and both suggested models or neither; only Other has no address; local ones are http on 127.0.0.1', () => {
  const ids = AI_PROVIDERS.map((p) => p.id);
  assert.deepEqual(ids, ['anthropic', 'openai', 'openrouter', 'gemini', 'mistral', 'groq', 'deepseek', 'ollama', 'lmstudio', 'other']);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of AI_PROVIDERS) {
    if (p.id === 'other') assert.equal(p.baseUrl, null);
    else if (p.local) {
      assert.equal(new URL(p.baseUrl!).protocol, 'http:');
      assert.equal(new URL(p.baseUrl!).hostname, '127.0.0.1');
      assert.equal(p.keyUrl, null, p.id);
      assert.equal(new URL(p.setupUrl!).protocol, 'https:');
    } else if (p.baseUrl) assert.equal(new URL(p.baseUrl).protocol, 'https:');
    assert.equal(!!p.chatModel, !!p.relevanceModel, p.id);
    for (const link of [p.keyUrl, p.termsUrl, p.pricingUrl]) if (link) assert.equal(new URL(link).protocol, 'https:', p.id);
    if (!p.local && p.id !== 'other') assert.ok(p.keyUrl && p.termsUrl && p.pricingUrl, p.id);
  }
});

test("the local services suggest the Qwen3.8 27B model by each catalogue's own name", () => {
  const model = (id: string) => AI_PROVIDERS.find((p) => p.id === id)?.chatModel;
  assert.equal(model('ollama'), 'qwen3.8:27b');
  assert.equal(model('lmstudio'), 'qwen/qwen3.8-27b');
});

test('a local origin gets token headroom for a model that thinks inside max_tokens', () => {
  assert.deepEqual(reasoningFor('http://127.0.0.1:11434', 'qwen3'), { headroomTokens: 1024 });
});

test('no service suggests a large model, and the lists leave them out', () => {
  for (const p of AI_PROVIDERS) for (const m of [p.chatModel, p.relevanceModel]) if (m) assert.doesNotMatch(m, LARGE_MODEL, p.id);
  for (const m of ['claude-opus-5-6', 'anthropic/claude-opus-5.6', 'claude-fable-5-2', 'gpt-6.2-astra', 'openai/gpt-6.2-astra', 'gemini-3.1-pro-preview', 'mistral-large-latest']) assert.match(m, LARGE_MODEL);
  for (const m of ['claude-sonnet-5-6', 'claude-haiku-5-5', 'gpt-6-luna', 'gemini-4-hydrogen', 'mistral-small-latest', 'qwen3.8:27b']) assert.doesNotMatch(m, LARGE_MODEL);
});
