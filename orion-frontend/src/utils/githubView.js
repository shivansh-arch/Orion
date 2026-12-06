// HTML for the GitHub settings and My Profile pages.
//
// Two kinds of untrusted text reach these functions:
// - GitHub data (repo names, languages, login): anyone can create a repo, so it is always escaped.
// - AI text (profile judgement, mentor questions and suggestions): it is built from that data,
//   so a repo README can steer it. It goes through `md`, the sanitising markdown renderer,
//   or is escaped as plain text. It is never inserted raw.
import { escapeHtml } from './html.js';

export const POLL_INTERVAL_MS = 3000;
export const IN_PROGRESS_LIMIT_MS = 30 * 60 * 1000;
export const MAX_ANSWER_CHARS = 2000;

const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize?';
const REPO_NAME = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

const CONNECT_ERRORS = {
  already_linked: 'This GitHub account is already connected to another Orion account. Disconnect it there first, or sign in to GitHub with a different account.',
  error: "Couldn't connect GitHub. The link may have expired. Please try again.",
};

// The message for "#/settings?github=<reason>". The reason comes from the URL,
// so it only picks a fixed message and is never shown itself.
export function connectErrorMessage(reason) {
  if (!reason) return null;
  return Object.hasOwn(CONNECT_ERRORS, reason) ? CONNECT_ERRORS[reason] : CONNECT_ERRORS.error;
}

// Only ever send the browser to GitHub's own authorize page.
export function isGithubAuthorizeUrl(url) {
  return typeof url === 'string' && url.startsWith(AUTHORIZE_URL);
}

function startedMs(value) {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function tooLong(since, now) {
  const ms = startedMs(since);
  return ms !== null && now - ms > IN_PROGRESS_LIMIT_MS;
}

// What is still running, and whether it has run so long that we stop waiting for it.
export function progress(status, now = Date.now()) {
  const sync = status?.sync;
  const profile = status?.profile;
  const syncing = sync?.status === 'syncing';
  const building = profile?.status === 'building';
  const stuck = (syncing && tooLong(sync.startedAt, now)) || (building && tooLong(profile.buildStartedAt, now));
  return { syncing, building, stuck };
}

export function shouldPoll(status, now = Date.now()) {
  const { syncing, building, stuck } = progress(status, now);
  return (syncing || building) && !stuck;
}

function formatDate(value) {
  const ms = startedMs(value);
  return ms === null ? '' : new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function count(n, word) {
  const value = Number.isFinite(n) ? n : 0;
  return `${value} ${word}${value === 1 ? '' : 's'}`;
}

const NOTICE = {
  info: 'border-primary/30 bg-primary/5 text-on-surface',
  warn: 'border-tertiary/40 bg-tertiary/5 text-on-surface',
  error: 'border-error/40 bg-error-container/10 text-error',
};

export function noticeHtml(kind, text, { spinner = false } = {}) {
  const icon = spinner
    ? '<span class="material-symbols-outlined animate-spin text-primary">progress_activity</span>'
    : `<span class="material-symbols-outlined">${kind === 'error' ? 'error' : 'info'}</span>`;
  return `<div class="flex items-center gap-3 px-4 py-3 rounded-lg border ${NOTICE[kind]}">${icon}<span>${escapeHtml(text)}</span></div>`;
}

// One line about the latest sync, plus a note while the profile is being written.
export function statusHtml(status, now = Date.now()) {
  const sync = status?.sync;
  const { syncing, building, stuck } = progress(status, now);
  const parts = [];

  if (stuck) {
    parts.push(noticeHtml('warn', 'This is taking much longer than usual. Reload the page later, or press Re-sync.'));
  } else if (syncing) {
    parts.push(noticeHtml('info', `Syncing your GitHub… ${count(sync.repos, 'repo')} and ${count(sync.commits, 'commit')} so far.`, { spinner: true }));
  } else if (building) {
    parts.push(noticeHtml('info', 'Writing your profile…', { spinner: true }));
  }

  if (!syncing && sync) {
    if (sync.status === 'error' || sync.status === 'partial') {
      parts.push(noticeHtml(sync.status === 'error' ? 'error' : 'warn', sync.message || 'The last sync did not finish.'));
    }
    if (sync.status === 'done' || sync.status === 'partial') {
      const when = formatDate(sync.finishedAt);
      parts.push(`<p class="text-sm text-on-surface-variant">Last synced${when ? ' ' + escapeHtml(when) : ''}: ${count(sync.repos, 'repo')}, ${count(sync.commits, 'new commit')}.</p>`);
    }
  }
  return parts.join('');
}

function chips(items) {
  return (items || [])
    .map(item => `<span class="px-3 py-1 rounded-full bg-primary/10 border border-primary/20 text-sm text-on-surface">${escapeHtml(item)}</span>`)
    .join('');
}

function mdList(items, md) {
  return (items || []).map(item => `<li class="md-inline">${md(item)}</li>`).join('');
}

export function repoLinkHtml(name) {
  if (typeof name === 'string' && REPO_NAME.test(name)) {
    return `<a class="text-primary hover:underline" href="https://github.com/${escapeHtml(name)}" target="_blank" rel="noopener noreferrer">${escapeHtml(name)}</a>`;
  }
  return `<span>${escapeHtml(name)}</span>`;
}

function section(title, icon, body) {
  return `
<section class="glass-panel p-6 rounded-xl space-y-4">
  <div class="flex items-center gap-3"><span class="material-symbols-outlined text-primary">${icon}</span><h2 class="font-headline-md text-xl">${escapeHtml(title)}</h2></div>
  ${body}
</section>`;
}

function languagesHtml(languages) {
  if (!languages?.length) return '<p class="text-on-surface-variant">No languages detected yet.</p>';
  const rows = languages.map(lang => {
    const first = formatDate(lang.firstSeen);
    const last = formatDate(lang.lastSeen);
    const span = first && last ? `${first} – ${last}` : '';
    return `<li class="flex justify-between gap-4 py-2 border-b border-outline-variant/10">
      <span class="font-medium">${escapeHtml(lang.name)}</span>
      <span class="text-sm text-on-surface-variant">${count(lang.repos, 'repo')}${span ? ' · ' + escapeHtml(span) : ''}</span>
    </li>`;
  });
  return `<ul>${rows.join('')}</ul>`;
}

export const EMAIL_NOTE = 'Only commits made with an email address on your GitHub account are counted. Commits under other emails will not show here.';

export function profileHtml(profile, md) {
  if (!profile) return '';
  if (profile.status === 'not_enough_data') {
    return noticeHtml('info', "Not enough public GitHub history yet. Push some code to a public repo, then press Re-sync.");
  }

  const facts = profile.facts || {};
  const judgement = profile.judgement;
  const parts = [];

  if (profile.status === 'failed') {
    parts.push(noticeHtml('error', "Couldn't write your profile this time. Press Re-sync to try again."));
  }

  parts.push(section('Overview', 'insights', `
    <p class="text-on-surface">${count(facts.repoCount, 'public repo')} · ${count(facts.commitCount, 'commit')}</p>
    ${facts.activeRepos?.length ? `<p class="text-sm text-on-surface-variant">Most active: ${facts.activeRepos.map(repoLinkHtml).join(', ')}</p>` : ''}
    <p class="text-xs text-on-surface-variant/70">${escapeHtml(EMAIL_NOTE)}</p>`));

  if (judgement) {
    parts.push(section('Skills', 'psychology', `
      <div class="flex flex-wrap gap-2">${chips(judgement.topSkills)}</div>
      ${judgement.projectKinds?.length ? `<p class="text-sm text-on-surface-variant">You mostly build:</p><div class="flex flex-wrap gap-2">${chips(judgement.projectKinds)}</div>` : ''}`));
  }

  parts.push(section('Languages', 'code', languagesHtml(facts.languages)));

  if (judgement) {
    parts.push(section('Strengths', 'trending_up', `<ul class="list-disc pl-5 space-y-2">${mdList(judgement.strengths, md)}</ul>`));
    parts.push(section('Gaps to work on', 'flag', `<ul class="list-disc pl-5 space-y-2">${mdList(judgement.gaps, md)}</ul>`));
    if (judgement.notableRepos?.length) {
      const repos = judgement.notableRepos.map(repo => `
        <li class="py-2 border-b border-outline-variant/10">
          <div class="font-medium">${repoLinkHtml(repo.name)}</div>
          <div class="text-sm text-on-surface-variant md-inline">${md(repo.why)}</div>
        </li>`);
      parts.push(section('Notable repos', 'star', `<ul>${repos.join('')}</ul>`));
    }
  }
  return parts.join('');
}

export function questionHtml(question, md) {
  return `<div class="md-inline text-on-surface">${md(question)}</div>`;
}

const DIFFICULTY = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

export function suggestionsHtml(suggestions, md) {
  return (suggestions || []).map(s => `
<article class="glass-card p-6 rounded-xl space-y-4">
  <div class="flex flex-wrap items-start justify-between gap-3">
    <h3 class="font-headline-md text-lg text-on-surface">${escapeHtml(s.name)}</h3>
    <div class="flex gap-2 text-xs">
      <span class="px-2 py-1 rounded bg-secondary/10 text-secondary">${escapeHtml(DIFFICULTY[s.difficulty] || s.difficulty)}</span>
      <span class="px-2 py-1 rounded bg-white/5 text-on-surface-variant">${escapeHtml(s.timeEstimate)}</span>
    </div>
  </div>
  <div class="md-inline text-on-surface">${md(s.pitch)}</div>
  <div class="text-sm text-on-surface-variant">
    <p class="font-semibold text-on-surface">Why it fits you</p>
    <div class="md-inline">${md(s.whyItFits)}</div>
  </div>
  <div class="text-sm text-on-surface-variant">Builds on: ${(s.reposCited || []).map(repoLinkHtml).join(', ')}</div>
  ${s.skills?.length ? `<div class="flex flex-wrap gap-2">${chips(s.skills)}</div>` : ''}
  <div>
    <p class="text-sm font-semibold text-on-surface mb-1">First steps</p>
    <ol class="list-decimal pl-5 space-y-1 text-sm">${mdList(s.firstSteps, md)}</ol>
  </div>
</article>`).join('');
}

// What to show after pressing Sync, or null. Only the core's "already running"
// 409 is silent (the page then shows that sync); a 409 with a code, such as
// no_ai_key, explains why nothing started.
export function syncErrorText({ ok, status, data } = {}) {
  if (ok) return null;
  if (status === 409 && !data?.code) return null;
  return data?.error || "Couldn't start the sync. Please try again.";
}
