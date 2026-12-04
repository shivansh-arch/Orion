import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isProviderAuthorizeUrl,
  providerLabel,
  signInMessage,
  signInMethodsHtml,
} from '../src/utils/signInView.js';

test('signInMessage has a fixed message per reason', () => {
  assert.equal(signInMessage('email_taken'), 'This email already has an Orion account. Log in with your password, then connect it in Settings.');
  assert.equal(signInMessage('already_linked'), 'That account is already linked to another Orion user.');
  assert.equal(signInMessage('unverified_email'), "Your email with that provider isn't verified, so Orion can't use it.");
  assert.equal(signInMessage('cancelled'), 'Sign-in was cancelled.');
  assert.equal(signInMessage('error'), 'Sign-in failed. Please try again.');
  assert.equal(signInMessage('linked'), 'Sign-in method connected.');
  assert.equal(signInMessage('unlinked'), 'Sign-in method removed.');
});

test('signInMessage ignores missing, unknown and hostile reasons', () => {
  for (const reason of [null, undefined, '', 'nope', '<img>', 'toString', '__proto__']) {
    assert.equal(signInMessage(reason), null, String(reason));
  }
});

test('providerLabel', () => {
  assert.equal(providerLabel('google'), 'Google');
  assert.equal(providerLabel('github'), 'GitHub');
});

test('isProviderAuthorizeUrl accepts only the real consent pages over https', () => {
  assert.equal(isProviderAuthorizeUrl('google', 'https://accounts.google.com/o/oauth2/v2/auth?state=x'), true);
  assert.equal(isProviderAuthorizeUrl('github', 'https://github.com/login/oauth/authorize?state=x'), true);
  for (const [provider, url] of [
    ['google', 'https://github.com/login/oauth/authorize'],
    ['google', 'http://accounts.google.com/o/oauth2/v2/auth'],
    ['google', 'https://accounts.google.com.evil.test/o/oauth2/v2/auth'],
    ['github', 'javascript:alert(1)'],
    ['github', 'not a url'],
    ['facebook', 'https://facebook.com/'],
  ]) {
    assert.equal(isProviderAuthorizeUrl(provider, url), false, url);
  }
});

test('signInMethodsHtml shows the password row and one row per configured provider', () => {
  const html = signInMethodsHtml({ hasPassword: true, identities: ['google'] }, ['google', 'github']);
  assert.match(html, /Password/);
  assert.match(html, /Set/);
  assert.match(html, /data-unlink="google"/);
  assert.match(html, /data-link="github"/);
  assert.doesNotMatch(html, /data-link="google"/);
});

test('signInMethodsHtml without a password, and with a linked provider no longer configured', () => {
  const html = signInMethodsHtml({ hasPassword: false, identities: ['github'] }, ['google']);
  assert.match(html, /Not set/);
  assert.match(html, /data-link="google"/);
  // Still listed, so it can be removed.
  assert.match(html, /data-unlink="github"/);
});
