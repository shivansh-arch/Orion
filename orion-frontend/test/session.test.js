import test from 'node:test';
import assert from 'node:assert/strict';

import { clearLegacyToken, getUserEmail, isAuthenticated, loadSession, logout, setSession } from '../src/auth.js';
import { getConversations, login } from '../src/api.js';

const USER = { id: '6b05e38475144e2cb81a3563', email: 'alice@orion.local' };

function reply(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

// Records every URL the code under test asks for.
function stubFetch(handler) {
  const urls = [];
  globalThis.fetch = async (url, options = {}) => {
    urls.push(url);
    return handler(url, options);
  };
  return urls;
}

test.beforeEach(() => setSession(null));

test('loadSession caches the user on 200', async () => {
  const fetchImpl = async url => (url === '/auth/me' ? reply(200, USER) : reply(404, {}));
  assert.deepEqual(await loadSession(fetchImpl), USER);
  assert.equal(isAuthenticated(), true);
  assert.equal(getUserEmail(), USER.email);
});

test('loadSession is null on 401', async () => {
  setSession(USER);
  assert.equal(await loadSession(async () => reply(401, { error: 'Authentication required.' })), null);
  assert.equal(isAuthenticated(), false);
  assert.equal(getUserEmail(), '');
});

test('loadSession is null when the server cannot be reached', async () => {
  assert.equal(await loadSession(async () => { throw new TypeError('fetch failed'); }), null);
  assert.equal(isAuthenticated(), false);
});

test('clearLegacyToken removes orion_jwt only', () => {
  const data = new Map([['orion_jwt', 'old.token'], ['theme', 'dark']]);
  const storage = { removeItem: key => data.delete(key) };
  clearLegacyToken(storage);
  assert.equal(data.has('orion_jwt'), false);
  assert.equal(data.get('theme'), 'dark');
});

test('login 401 returns the server error and does not end the session', async () => {
  setSession(USER);
  stubFetch(() => reply(401, { error: 'Invalid email or password.' }));
  assert.deepEqual(await login('alice@orion.local', 'wrong'), { error: 'Invalid email or password.' });
  assert.equal(isAuthenticated(), true);
});

test('a 401 on a normal request ends the session without calling /auth/logout', async () => {
  setSession(USER);
  const urls = stubFetch(() => reply(401, { error: 'Invalid or expired session.' }));
  await assert.rejects(getConversations());
  assert.equal(isAuthenticated(), false);
  assert.ok(urls.every(url => !url.includes('/auth/logout')), urls.join(', '));
});

test('logout used as a click handler still revokes the session on the server', async () => {
  setSession(USER);
  const urls = stubFetch(() => reply(200, { ok: true }));
  // Pages do addEventListener('click', logout), so logout receives the click event.
  await logout({ type: 'click', target: {} });
  assert.deepEqual(urls, ['/auth/logout']);
  assert.equal(isAuthenticated(), false);
});

test('requests carry no Authorization header', async () => {
  let seen;
  stubFetch((url, options) => {
    seen = options.headers || {};
    return reply(200, []);
  });
  await getConversations();
  assert.equal('Authorization' in seen, false);
});
