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

test('chatErrorText shows the AI-off notice without an "Error:" prefix', async () => {
  const { chatErrorText } = await import('../src/utils/answer.js');
  const notice = "Orion's AI isn't switched on yet. Soon you'll add your own API key in Settings to start chatting.";
  assert.equal(chatErrorText({ error: notice, code: 'ai_off' }), notice);
  assert.equal(chatErrorText({ error: 'Message is too long.' }), 'Error: Message is too long.');
});
