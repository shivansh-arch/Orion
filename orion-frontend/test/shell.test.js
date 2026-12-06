import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NAV_ITEMS, sidebarHtml, mobileNavHtml, spaceBackdropHtml } from '../src/components/shell.js';
import { startStarfield } from '../src/utils/starfield.js';
import { fakeEnv, loopContract } from './helpers/fakeCanvas.js';

const APP_PAGES = ['chat', 'agents', 'profile', 'settings'];

test('the sidebar lists every page once and marks only the current one', () => {
  for (const active of APP_PAGES) {
    const html = sidebarHtml({ active, email: 'ada@example.com' });
    for (const item of NAV_ITEMS) {
      assert.equal(html.split(`data-nav="${item.id}"`).length - 1, 1, item.id);
    }
    assert.equal(html.split('aria-current="page"').length - 1, 1);
    assert.match(html, new RegExp(`data-nav="${active}"[^>]*aria-current="page"`));
  }
});

test('the sidebar has the shared controls and escapes the email', () => {
  const html = sidebarHtml({ active: 'chat', email: '<b>ada@example.com', middle: '<div id="slot"></div>' });
  assert.match(html, /id="new-chat-btn"/);
  assert.match(html, /id="logout-btn"/);
  assert.match(html, /data-theme-toggle/);
  assert.match(html, /<div id="slot"><\/div>/);
  assert.ok(!html.includes('<b>ada'), 'email is escaped');
  assert.match(html, />&lt;<\/span>|>A<\/span>/, 'shows an initial');
  assert.match(html, /<svg[^>]*aria-hidden="true"/, 'constellation logo');
});

test('the phone bar marks the current page and has the new-chat button', () => {
  const html = mobileNavHtml('profile');
  assert.match(html, /data-nav="profile"[^>]*aria-current="page"/);
  assert.match(html, /id="mobile-new-chat"/);
  assert.equal(html.split('aria-current="page"').length - 1, 1);
});

test('the space backdrop is decoration only', () => {
  const html = spaceBackdropHtml();
  assert.match(html, /<canvas id="app-space"[^>]*aria-hidden="true"/);
  assert.match(html, /pointer-events-none/);
});

test('every app page uses the shared shell and no longer builds its own sidebar', () => {
  for (const page of APP_PAGES) {
    const text = readFileSync(new URL(`../src/pages/${page}.js`, import.meta.url), 'utf8');
    assert.match(text, /sidebarHtml\(\{\s*active: '/, `${page} renders the shared sidebar`);
    assert.match(text, /initShell\(/, `${page} wires the shared sidebar`);
    assert.ok(!text.includes('<aside class="fixed h-screen w-[280px]'), `${page} still has its own sidebar`);
  }
});

loopContract(test, assert, 'starfield', startStarfield);

test('the starfield drifts: stars move between frames', () => {
  const env = fakeEnv();
  const arcs = [];
  env.ctx.arc = (x, y) => arcs.push([x, y]);
  startStarfield(env.canvas, { win: env.win, doc: env.doc });
  env.runFrame();
  const first = arcs.splice(0);
  for (let i = 0; i < 30; i += 1) env.runFrame();
  const later = arcs.splice(0, first.length);
  assert.ok(first.length > 50, 'draws a field of stars');
  assert.ok(first.some(([x, y], i) => x !== later[i][0] || y !== later[i][1]));
});

test('the API key box is not a password field, so password managers never fill it', () => {
  const text = readFileSync(new URL('../src/pages/settings.js', import.meta.url), 'utf8');
  const tag = text.match(/<input id="ai-key"[^>]*>/)[0];
  assert.doesNotMatch(tag, /type="password"/);
  assert.match(tag, /type="text"/);
  assert.match(tag, /autocomplete="off"/);
  assert.match(tag, /class="[^"]*secret-input/, 'still shown as dots');
  assert.match(tag, /data-1p-ignore/);
  assert.match(tag, /data-lpignore="true"/);
});
