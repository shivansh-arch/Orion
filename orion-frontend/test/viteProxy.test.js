import test from 'node:test';
import assert from 'node:assert/strict';

import config from '../vite.config.js';

// In development the browser reaches Node only through these proxies: an API
// path missing here gets Vite's index.html instead of the API's answer.
test('the dev server proxies every API path to Node', () => {
  const proxied = Object.keys(config.server.proxy);
  for (const path of ['/auth', '/chat', '/conversations', '/github', '/mentor', '/settings/ai']) {
    assert.ok(proxied.includes(path), path);
  }
});
