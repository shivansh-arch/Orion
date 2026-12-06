import test from 'node:test';
import assert from 'node:assert/strict';

import { pickAnswer, NO_ANSWER_TEXT } from '../src/utils/answer.js';

test('returns the agent answer from the chat response', () => {
  assert.equal(pickAnswer({ response: { answer: 'Paris', iterations: 2 } }), 'Paris');
});

test('accepts a plain string response', () => {
  assert.equal(pickAnswer({ response: 'Hello' }), 'Hello');
});

test('never shows raw JSON when the answer is empty or missing', () => {
  const cases = [
    { response: { answer: '', iterations: 7, activity: ['Started research'] } },
    { response: { answer: '   ' } },
    { response: { iterations: 1 } },
    { response: { answer: { nested: true } } },
    {},
  ];
  for (const data of cases) {
    assert.equal(pickAnswer(data), NO_ANSWER_TEXT, JSON.stringify(data));
  }
});

test('chatErrorText shows AI notices without an "Error:" prefix', async () => {
  const { chatErrorText } = await import('../src/utils/answer.js');
  const notices = {
    ai_off: "Orion's AI is switched off on this server.",
    no_ai_key: 'Add your AI provider and API key in Settings → AI model to start chatting.',
    bad_key: 'Your API key was rejected by Groq.',
    bad_model: "Groq doesn't have the model 'x'.",
    rate_limited: "Groq says you've hit your rate limit. Try again later.",
    provider_error: "Groq didn't answer. Try again.",
    model_unsuitable: "This model can't use tools or JSON replies, which Orion needs. Pick a different model.",
  };
  for (const [code, notice] of Object.entries(notices)) {
    assert.equal(chatErrorText({ error: notice, code }), notice, code);
  }
  assert.equal(chatErrorText({ error: 'Message is too long.' }), 'Error: Message is too long.');
  assert.equal(chatErrorText({ error: 'Boom.', code: 'something_else' }), 'Error: Boom.');
});
