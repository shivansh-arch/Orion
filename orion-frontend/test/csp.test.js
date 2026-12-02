import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

function policy() {
  const meta = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
  assert.ok(meta, 'index.html has a Content-Security-Policy meta tag');
  return meta[1];
}

function directive(name) {
  const found = policy().split(';').map(part => part.trim()).find(part => part.startsWith(`${name} `));
  return found ? found.slice(name.length).trim() : null;
}

test('index.html declares a strict CSP', () => {
  assert.equal(directive('script-src'), "'self'");
  assert.equal(directive('object-src'), "'none'");
  assert.equal(directive('base-uri'), "'self'");
  assert.equal(directive('default-src'), "'self'");
});

test('index.html has no inline or third-party scripts', () => {
  const scripts = html.match(/<script\b[^>]*>/gi) || [];
  assert.ok(scripts.length > 0, 'the app entry script is still there');
  for (const tag of scripts) {
    const src = tag.match(/\ssrc="([^"]+)"/i);
    assert.ok(src, `inline script: ${tag}`);
    assert.ok(!/^https?:/i.test(src[1]), `third-party script: ${src[1]}`);
  }
  assert.ok(!html.includes('cdn.tailwindcss.com'));
});
