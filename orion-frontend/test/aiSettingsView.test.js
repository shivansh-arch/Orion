import test from 'node:test';
import assert from 'node:assert/strict';

import { AI_PROVIDERS, aiFormError, providerInfo, savedAiLabel } from '../src/utils/aiSettingsView.js';

const GOOD = { provider: 'groq', model: 'openai/gpt-oss-20b', apiKey: 'gsk_live_secret_key_9876' };

test('the three providers, each with its own key page', () => {
  assert.deepEqual(AI_PROVIDERS.map((p) => p.id), ['groq', 'openai', 'openrouter']);
  assert.deepEqual(AI_PROVIDERS.map((p) => p.label), ['Groq', 'OpenAI', 'OpenRouter']);
  for (const p of AI_PROVIDERS) {
    assert.match(p.keyUrl, /^https:\/\//, p.id);
    assert.ok(Array.isArray(p.suggestions), p.id);
  }
  assert.deepEqual(providerInfo('groq').suggestions, ['openai/gpt-oss-20b']);
  assert.equal(providerInfo('evil'), undefined);
});

test('aiFormError matches the server rules and wording', () => {
  const cases = [
    [GOOD, null],
    [{ ...GOOD, model: '  openai/gpt-oss-20b  ' }, null],
    [{ ...GOOD, provider: 'evil' }, 'Pick Groq, OpenAI or OpenRouter.'],
    [{ ...GOOD, provider: '' }, 'Pick Groq, OpenAI or OpenRouter.'],
    [{ ...GOOD, model: 'gpt 4' }, 'Enter a model ID (no spaces).'],
    [{ ...GOOD, model: '' }, 'Enter a model ID (no spaces).'],
    [{ ...GOOD, model: 'm'.repeat(201) }, 'Enter a model ID (no spaces).'],
    [{ ...GOOD, apiKey: '1234567' }, 'Paste your API key (no spaces).'],
    [{ ...GOOD, apiKey: 'gsk_has space_1234' }, 'Paste your API key (no spaces).'],
    [{ ...GOOD, apiKey: 'k'.repeat(501) }, 'Paste your API key (no spaces).'],
    [{ ...GOOD, apiKey: undefined }, 'Paste your API key (no spaces).'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(aiFormError(input), expected, JSON.stringify(input).slice(0, 80));
  }
});

test('savedAiLabel shows the saved model and only the last 4 key characters', () => {
  assert.equal(savedAiLabel({ configured: false }), 'No AI model saved yet.');
  assert.equal(
    savedAiLabel({ configured: true, provider: 'groq', model: 'openai/gpt-oss-20b', keyLast4: '9876' }),
    'Saved: Groq · openai/gpt-oss-20b · key ends in 9876',
  );
});

test('savedAiLabel escapes what it shows', () => {
  const label = savedAiLabel({ configured: true, provider: 'openrouter', model: '<img src=x onerror=alert(1)>', keyLast4: '<b>1' });
  assert.ok(!label.includes('<img'), label);
  assert.ok(!label.includes('<b>'), label);
  assert.match(label, /^Saved: OpenRouter · &lt;img/);
});
