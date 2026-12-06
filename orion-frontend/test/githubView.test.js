import test from 'node:test';
import assert from 'node:assert/strict';

import { escapeHtml } from '../src/utils/html.js';
import {
  IN_PROGRESS_LIMIT_MS,
  connectErrorMessage,
  isGithubAuthorizeUrl,
  profileHtml,
  questionHtml,
  repoLinkHtml,
  shouldPoll,
  statusHtml,
  suggestionsHtml,
  syncErrorText,
} from '../src/utils/githubView.js';
import { hashParams, routePath } from '../src/router.js';
import { mentorAnswer, mentorRevise } from '../src/api.js';

const ATTACK = '<img src=x onerror=alert(1)>';
const NOW = Date.parse('2026-12-02T12:00:00Z');
const minutesAgo = m => new Date(NOW - m * 60 * 1000).toISOString();

// Stands in for renderMarkdown: marks what went through it, and escapes like the real one would.
const md = text => `<md>${escapeHtml(text)}</md>`;

function assertNoRawAttack(html) {
  assert.ok(!html.includes('<img'), html);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), 'the text is still shown, escaped');
}

test('escapeHtml escapes every character that can break out of text or an attribute', () => {
  assert.equal(escapeHtml(`<a href="x" title='y'>&</a>`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(42), '42');
});

test('polls while the sync runs or the profile is being written', () => {
  assert.equal(shouldPoll({ sync: { status: 'syncing', startedAt: minutesAgo(1) } }, NOW), true);
  assert.equal(shouldPoll({ sync: { status: 'done' }, profile: { status: 'building', buildStartedAt: minutesAgo(1) } }, NOW), true);
  assert.equal(shouldPoll({ sync: { status: 'done' }, profile: { status: 'ready' } }, NOW), false);
  assert.equal(shouldPoll({ sync: { status: 'error' }, profile: null }, NOW), false);
  assert.equal(shouldPoll({ connected: true, sync: null, profile: null }, NOW), false);
});

test('stops polling once something has been in progress for over 30 minutes', () => {
  const limit = IN_PROGRESS_LIMIT_MS / 60000;
  assert.equal(shouldPoll({ sync: { status: 'syncing', startedAt: minutesAgo(limit + 1) } }, NOW), false);
  assert.equal(shouldPoll({ profile: { status: 'building', buildStartedAt: minutesAgo(limit + 1) } }, NOW), false);
  assert.match(statusHtml({ sync: { status: 'syncing', startedAt: minutesAgo(limit + 1) } }, NOW), /much longer than usual/);
});

test('the status line shows progress, the sync message, and the profile being written', () => {
  assert.match(statusHtml({ sync: { status: 'syncing', startedAt: minutesAgo(1), repos: 3, commits: 1 } }, NOW), /3 repos and 1 commit so far/);
  assert.match(statusHtml({ sync: { status: 'done', finishedAt: minutesAgo(2), repos: 35, commits: 0 }, profile: { status: 'building', buildStartedAt: minutesAgo(1) } }, NOW), /Writing your profile/);
  const error = statusHtml({ sync: { status: 'error', message: ATTACK } }, NOW);
  assertNoRawAttack(error);
});

test('GitHub data in the profile is escaped and AI text goes through the markdown renderer', () => {
  const profile = {
    status: 'ready',
    facts: {
      repoCount: 2,
      commitCount: 10,
      activeRepos: ['me/good-repo'],
      languages: [{ name: ATTACK, repos: 2, firstSeen: '2024-01-01', lastSeen: '2026-11-01' }],
    },
    judgement: {
      topSkills: [ATTACK],
      projectKinds: ['CLIs'],
      strengths: ['Ships **small** tools'],
      gaps: ['Few tests'],
      notableRepos: [{ name: 'me/good-repo', why: 'Clean code' }],
    },
  };
  const html = profileHtml(profile, md);
  assertNoRawAttack(html);
  assert.match(html, /<md>Ships \*\*small\*\* tools<\/md>/);
  assert.match(html, /<md>Clean code<\/md>/);
  assert.match(html, /href="https:\/\/github.com\/me\/good-repo"/);
  assert.match(html, /Only commits made with an email address on your GitHub account/);
});

test('a profile without enough history explains what to do', () => {
  assert.match(profileHtml({ status: 'not_enough_data', facts: {}, judgement: null }, md), /Not enough public GitHub history yet/);
});

test('a failed profile build says so and keeps the facts', () => {
  const html = profileHtml({ status: 'failed', facts: { repoCount: 4, commitCount: 9 }, judgement: null }, md);
  assert.match(html, /Couldn&#39;t write your profile/);
  assert.match(html, /4 public repos/);
});

test('repo links are only built for names shaped like owner/repo', () => {
  assert.match(repoLinkHtml('me/repo.js'), /href="https:\/\/github.com\/me\/repo.js"/);
  for (const bad of ['javascript:alert(1)', 'me/repo" onclick="x', '../../evil', ATTACK]) {
    const html = repoLinkHtml(bad);
    assert.ok(!html.includes('href'), bad);
    assert.ok(!html.includes('<img'), bad);
  }
});

test('mentor questions and suggestions: AI text is rendered, everything else escaped', () => {
  assert.equal(questionHtml('How much **time**?', md), '<div class="md-inline text-on-surface"><md>How much **time**?</md></div>');

  const html = suggestionsHtml([{
    name: ATTACK,
    pitch: 'A pitch',
    whyItFits: 'It fits',
    reposCited: ['me/repo', ATTACK],
    skills: [ATTACK],
    difficulty: 'intermediate',
    timeEstimate: ATTACK,
    firstSteps: ['one', 'two', 'three'],
  }], md);
  assertNoRawAttack(html);
  for (const text of ['A pitch', 'It fits', 'one', 'two', 'three']) {
    assert.ok(html.includes(`<md>${text}</md>`), text);
  }
  assert.match(html, /Intermediate/);
});

test('a failed connect explains itself, and URL text never reaches the page', () => {
  assert.match(connectErrorMessage('already_linked'), /already connected to another Orion account/);
  assert.match(connectErrorMessage('error'), /Couldn't connect GitHub/);
  // Anything else gets the generic message, not the text from the URL.
  for (const other of [ATTACK, 'toString', '__proto__']) {
    assert.equal(connectErrorMessage(other), connectErrorMessage('error'), other);
  }
  assert.equal(connectErrorMessage(null), null);
});

test('only GitHub authorize URLs are followed after Connect', () => {
  assert.equal(isGithubAuthorizeUrl('https://github.com/login/oauth/authorize?client_id=x&state=y'), true);
  for (const bad of ['https://evil.example/login/oauth/authorize?', 'https://github.com.evil.example/login/oauth/authorize?', 'javascript:alert(1)', '', undefined, { url: 'x' }]) {
    assert.equal(isGithubAuthorizeUrl(bad), false, String(bad));
  }
});

test('a hash with a query still finds its page, and the query can be read', () => {
  assert.equal(routePath('#/settings?github=error'), '#/settings');
  assert.equal(routePath('#/profile'), '#/profile');
  assert.equal(routePath(''), '');
  assert.equal(hashParams('#/settings?github=error').get('github'), 'error');
  assert.equal(hashParams('#/settings').get('github'), null);
});

test('mentor calls refuse a session id that could change the request path', () => {
  for (const bad of ['../sync', 'a'.repeat(31), 'A'.repeat(32), `${'a'.repeat(32)}/x`]) {
    assert.throws(() => mentorAnswer(bad, 'x'), /Invalid session id/, bad);
    assert.throws(() => mentorRevise(bad, 'x'), /Invalid session id/, bad);
  }
});

test('a refused sync shows why, except when one is already running', () => {
  assert.equal(syncErrorText({ ok: true, status: 202, data: { status: 'syncing' } }), null);
  // The core's own 409: the page just shows the running sync.
  assert.equal(syncErrorText({ ok: false, status: 409, data: { error: 'A sync is already running.' } }), null);
  // No saved AI key is also a 409, and must not be swallowed.
  const noKey = 'Add your AI provider and API key in Settings → AI model to start chatting.';
  assert.equal(syncErrorText({ ok: false, status: 409, data: { error: noKey, code: 'no_ai_key' } }), noKey);
  assert.equal(syncErrorText({ ok: false, status: 503, data: { error: "Orion's AI is switched off on this server.", code: 'ai_off' } }),
    "Orion's AI is switched off on this server.");
  assert.equal(syncErrorText({ ok: false, status: 502, data: {} }), "Couldn't start the sync. Please try again.");
});
