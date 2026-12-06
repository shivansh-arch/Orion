import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const PAGES = new URL('../src/pages/', import.meta.url);
const pages = readdirSync(PAGES).filter((f) => f.endsWith('.js'))
  .map((file) => ({ file, text: readFileSync(new URL(file, PAGES), 'utf8') }));

// Ways a control gets its behaviour without an id of its own: shared handlers
// (data-nav in each page, theme toggles in main.js, data-scroll on the homepage),
// form submit, real links, or buttons built in code next to their listener.
const WIRED = /\sid="|data-nav=|data-theme-toggle|data-theme-choice|data-scroll=|data-provider=|data-suggest=|type="submit"|delete-conv-btn|copy-code-btn/;

test('no link goes nowhere', () => {
  for (const { file, text } of pages) {
    assert.doesNotMatch(text, /href="#"/, `${file} has href="#"`);
  }
});

test('every button is wired to something', () => {
  for (const { file, text } of pages) {
    for (const tag of text.match(/<button\b[^>]*>/g) || []) {
      assert.match(tag, WIRED, `${file}: ${tag.slice(0, 90)}`);
    }
  }
});

test('every fixed button id is used by its page', () => {
  for (const { file, text } of pages) {
    for (const [tag, id] of text.matchAll(/<button\b[^>]*\sid="([a-z][a-z0-9-]*)"[^>]*>/g)) {
      if (tag.includes('data-provider=')) continue; // sign-in buttons, wired together in auth.js
      const uses = text.split(`'${id}'`).length - 1 + text.split(`"#${id}"`).length - 1;
      assert.ok(uses > 0, `${file}: #${id} has no handler`);
    }
  }
});

test('no switch or text box pretends to save something', () => {
  for (const { file, text } of pages) {
    for (const tag of text.match(/<input\b[^>]*>/g) || []) {
      assert.ok(/\sid="|readonly/.test(tag), `${file}: unwired input ${tag.slice(0, 90)}`);
    }
  }
});

test('the site claims only what Orion does', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const everything = pages.map((p) => p.text).join('\n') + html;
  for (const claim of ['@orion/sdk', 'infinite memory', 'Infinite Tools', 'Talk to Sales', 'Watch Demo', '+12',
    'Search resources', 'Predictive State', 'Zero-Latency', 'Compute Usage', 'Command Bar', '© 2024', 'Neural', 'Engineered for', 'Computational Elegance']) {
    assert.ok(!everything.includes(claim), `still claims "${claim}"`);
  }
});

test('each sidebar entry opens a different page', () => {
  for (const { file, text } of pages) {
    const sidebar = text.slice(text.indexOf('<aside'), text.indexOf('</aside>'));
    const targets = [...sidebar.matchAll(/data-nav="([a-z]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(targets).size, targets.length, `${file} sidebar repeats ${targets}`);
  }
});
