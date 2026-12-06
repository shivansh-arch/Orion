import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Google requires a public privacy policy URL before the sign-in screen can
// leave Testing. Vite copies public/ to the site root: /privacy.html.
const page = () => readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');

test('privacy page says what Orion stores and how to get it deleted', () => {
  const html = page();
  assert.match(html, /<title>[^<]*Privacy[^<]*<\/title>/);
  for (const topic of [/email/i, /password/i, /Google/, /GitHub/, /conversations/i, /cookie/i, /MongoDB Atlas/, /Render/, /delet/i]) {
    assert.match(html, topic, String(topic));
  }
  assert.match(html, /href="\/"/, 'links back to Orion');
});

test('privacy page runs no scripts, so it passes the CSP', () => {
  assert.doesNotMatch(page(), /<script/i);
});

test('privacy page explains how users\' own AI keys are handled', () => {
  const ai = page().split('<h2>AI features</h2>')[1].split('<h2>')[0];
  assert.match(ai, /encrypted/);
  assert.match(ai, /Settings → AI model/);
  assert.match(ai, /never shown/);
  assert.doesNotMatch(ai, /currently switched off/);
});
