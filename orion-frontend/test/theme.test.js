import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

import { DARK, LIGHT, cssVariables } from '../src/theme/palette.js';
import { THEME_KEY, applyTheme, preferredTheme, setThemeChoice, themeChoice, themeToggleHtml, toggleTheme } from '../src/theme/theme.js';
import tailwindConfig from '../tailwind.config.js';

// ---------- palette ----------

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('light and dark define exactly the same colours', () => {
  assert.deepEqual(Object.keys(LIGHT).sort(), Object.keys(DARK).sort());
  for (const palette of [LIGHT, DARK]) {
    for (const [name, hex] of Object.entries(palette)) assert.match(hex, /^#[0-9a-f]{6}$/i, name);
  }
});

test('every Tailwind colour follows the theme', () => {
  const colors = tailwindConfig.theme.extend.colors;
  assert.deepEqual(Object.keys(colors).sort(), Object.keys(DARK).sort());
  for (const [name, value] of Object.entries(colors)) {
    assert.equal(value, `rgb(var(--c-${name}) / <alpha-value>)`, name);
  }
  assert.deepEqual(cssVariables({ primary: '#c0c1ff' }), { '--c-primary': '192 193 255' });
});

test('text stays readable in both themes (WCAG AA, 4.5:1)', () => {
  for (const [label, p] of [['light', LIGHT], ['dark', DARK]]) {
    for (const [fg, bg] of [['on-surface', 'surface'], ['on-surface-variant', 'surface'], ['on-surface', 'surface-container'],
      ['on-primary', 'primary'], ['primary', 'background'], ['error', 'background'], ['on-surface-variant', 'surface-container-high']]) {
      assert.ok(contrast(p[fg], p[bg]) >= 4.5, `${label}: ${fg} on ${bg} is ${contrast(p[fg], p[bg]).toFixed(2)}`);
    }
  }
});

test('no page hard-codes white, black or dark-only colours', () => {
  const dirs = ['../src/pages/', '../src/utils/'];
  for (const dir of dirs) {
    for (const file of readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith('.js'))) {
      const text = readFileSync(new URL(dir + file, import.meta.url), 'utf8');
      // Google's logo keeps its brand colours (signInView.js).
      const found = text.match(/\b(?:bg|text|border|from|to|via|shadow|ring)-(?:white|black)\b|#0A0A0A|rgba?\(\s*\d|#5de6ff/gi) || [];
      assert.deepEqual(found, [], `${dir}${file}`);
    }
  }
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.deepEqual(css.match(/rgba?\(\s*\d|#[0-9a-f]{6}\b/gi) || [], [], 'styles.css');
});

// ---------- switching ----------

function fakeRoot() {
  const classes = new Set(['dark']);
  return {
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    style: {},
    has: (c) => classes.has(c),
  };
}
function fakeStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

test('a saved choice wins, otherwise the system setting decides', () => {
  assert.equal(preferredTheme({ stored: 'light', systemDark: true }), 'light');
  assert.equal(preferredTheme({ stored: 'dark', systemDark: false }), 'dark');
  assert.equal(preferredTheme({ stored: null, systemDark: false }), 'light');
  assert.equal(preferredTheme({ stored: null, systemDark: true }), 'dark');
  assert.equal(preferredTheme({ stored: 'purple', systemDark: true }), 'dark');
});

test('applying and toggling a theme updates the page and remembers it', () => {
  const root = fakeRoot();
  const storage = fakeStorage();
  applyTheme('light', { root, storage });
  assert.equal(root.has('dark'), false);
  assert.equal(root.style.colorScheme, 'light');
  assert.equal(storage.data[THEME_KEY], 'light');
  assert.equal(toggleTheme({ root, storage }), 'dark');
  assert.equal(root.has('dark'), true);
  assert.equal(storage.data[THEME_KEY], 'dark');
});

test('blocked storage does not stop the switch', () => {
  const root = fakeRoot();
  const storage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(toggleTheme({ root, storage }), 'light');
  assert.equal(root.has('dark'), false);
});

test('the toggle button is a real, labelled button with no inline handler', () => {
  const html = themeToggleHtml();
  assert.match(html, /^<button type="button"[^>]*data-theme-toggle/);
  assert.match(html, /aria-label="Switch between light and dark mode"/);
  assert.doesNotMatch(html, /\son[a-z]+=/i);
});

// ---------- no flash on load ----------

function runInit({ stored = null, systemDark = true, storageThrows = false } = {}) {
  const root = fakeRoot();
  const context = {
    document: { documentElement: root },
    localStorage: { getItem: (k) => { if (storageThrows) throw new Error('blocked'); return k === THEME_KEY ? stored : null; } },
    matchMedia: (q) => ({ matches: q === '(prefers-color-scheme: dark)' ? systemDark : false }),
  };
  vm.runInNewContext(readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8'), context);
  return root;
}

test('the start-up script picks the theme before the page paints', () => {
  assert.equal(runInit({ stored: 'light', systemDark: true }).has('dark'), false);
  assert.equal(runInit({ stored: 'dark', systemDark: false }).has('dark'), true);
  assert.equal(runInit({ systemDark: false }).has('dark'), false);
  assert.equal(runInit({ systemDark: true }).has('dark'), true);
  assert.equal(runInit({ storageThrows: true, systemDark: false }).has('dark'), false);
});

test('index.html loads the start-up script in <head>, before the app', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /<script src="\/theme-init\.js"><\/script>/);
  assert.match(head, /<meta name="color-scheme" content="dark light"/);
});

test('Settings can choose dark, light, or follow the system again', () => {
  const root = fakeRoot();
  const storage = { ...fakeStorage(), removeItem(k) { delete this.data[k]; } };
  storage.data = {};
  storage.getItem = (k) => (k in storage.data ? storage.data[k] : null);
  storage.setItem = (k, v) => { storage.data[k] = String(v); };
  const env = { root, storage, systemDark: () => false };

  assert.equal(themeChoice(env), 'system');
  setThemeChoice('dark', env);
  assert.equal(themeChoice(env), 'dark');
  assert.equal(root.has('dark'), true);

  setThemeChoice('system', env); // the device is in light mode
  assert.equal(themeChoice(env), 'system');
  assert.equal(THEME_KEY in storage.data, false);
  assert.equal(root.has('dark'), false);
});
