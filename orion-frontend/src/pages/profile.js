import { getUserEmail, logout } from '../auth.js';
import { navigate } from '../router.js';
import { githubStatus, githubSync, mentorAnswer, mentorRevise, mentorStart } from '../api.js';
import { renderMarkdown } from '../utils/markdown.js';
import { escapeHtml } from '../utils/html.js';
import { themeToggleHtml } from '../theme/theme.js';
import {
  MAX_ANSWER_CHARS,
  POLL_INTERVAL_MS,
  noticeHtml,
  profileHtml,
  progress,
  questionHtml,
  shouldPoll,
  statusHtml,
  suggestionsHtml,
  syncErrorText,
} from '../utils/githubView.js';

const NAV = 'flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer';
const NAV_ACTIVE = 'flex items-center gap-4 px-4 py-3 text-primary font-bold border-r-2 border-primary bg-tint/5 rounded-lg group cursor-pointer';
const BUTTON = 'px-6 py-2 rounded-lg font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed';
const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:opacity-90`;
const OUTLINE = `${BUTTON} border border-outline-variant/30 hover:border-primary hover:text-primary`;
const TEXTAREA = 'w-full bg-surface-container-lowest border border-outline-variant/30 focus:border-primary/50 focus:ring-0 rounded-lg px-4 py-3 text-on-surface outline-none transition-all resize-y';

export function render() {
  const email = escapeHtml(getUserEmail());
  return `
<div class="flex h-screen overflow-hidden">
  <aside class="fixed h-screen w-[280px] left-0 top-0 bg-surface-container-lowest/80 backdrop-blur-xl border-r border-outline-variant/10 shadow-sm flex flex-col py-margin-desktop z-40 hidden lg:flex">
    <div class="px-8 mb-12">
      <div class="font-display-lg text-display-lg font-semibold tracking-tighter text-primary">Orion AI</div>
      <div class="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-widest mt-1 opacity-60">Computational Elegance</div>
    </div>
    <nav class="flex-1 px-4 space-y-1">
      <a class="${NAV}" data-nav="chat"><span class="material-symbols-outlined group-hover:text-primary">dashboard</span><span>Dashboard</span></a>
      <a class="${NAV}" data-nav="agents"><span class="material-symbols-outlined group-hover:text-primary">smart_toy</span><span>Agents</span></a>
      <a class="${NAV_ACTIVE}" data-nav="profile"><span class="material-symbols-outlined">person</span><span>My Profile</span></a>
      <a class="${NAV}" data-nav="settings"><span class="material-symbols-outlined group-hover:text-primary">settings</span><span>Settings</span></a>
    </nav>
    <div class="mt-auto px-4 space-y-1 border-t border-outline-variant/10 pt-6">
      <div class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium">
        <span class="material-symbols-outlined">account_circle</span><span class="truncate text-sm">${email}</span>
      </div>
      <div class="flex items-center justify-between px-4 py-1 text-on-surface-variant font-medium"><span>Theme</span>${themeToggleHtml()}</div>
      <a id="profile-logout" class="${NAV}"><span class="material-symbols-outlined">logout</span><span>Logout</span></a>
    </div>
  </aside>

  <main class="flex-1 ml-0 lg:ml-[280px] overflow-y-auto px-4 lg:px-margin-desktop py-margin-desktop custom-scrollbar">
    <div class="max-w-4xl mx-auto space-y-8 pb-32">
      <header class="flex flex-wrap items-end justify-between gap-4">
        <div class="space-y-2">
          <h1 class="font-display-lg text-display-lg text-on-surface">My Profile</h1>
          <p id="profile-subtitle" class="text-on-surface-variant font-body-lg">What your public GitHub says about you as a developer.</p>
        </div>
        <div class="flex gap-3">
          <button class="${OUTLINE} lg:hidden" data-nav="chat">Back to chat</button>
          <button id="profile-sync" class="${PRIMARY} hidden">Re-sync</button>
        </div>
      </header>
      <div id="profile-notice" class="space-y-3"></div>
      <div id="profile-status" class="space-y-3"></div>
      <div id="profile-body" class="space-y-6"><p class="text-on-surface-variant">Loading…</p></div>

      <section id="mentor" class="glass-panel p-6 rounded-xl space-y-5 hidden">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">lightbulb</span>
          <h2 class="font-headline-md text-xl">Your next project</h2>
        </div>
        <p class="text-on-surface-variant">Answer a few questions and the mentor will suggest projects that build on what you have already made.</p>
        <div id="mentor-turns" class="space-y-4"></div>
        <div id="mentor-notice"></div>
        <div id="mentor-step"></div>
        <div id="mentor-suggestions" class="space-y-4"></div>
      </section>
    </div>
  </main>
</div>`;
}

export function init() {
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => navigate('#/' + el.dataset.nav));
  });
  document.getElementById('profile-logout')?.addEventListener('click', logout);

  const el = id => document.getElementById(id);
  let alive = true;
  let pollTimer = null;
  let syncing = false;

  // ---------- GitHub status and profile ----------

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = null;
  }

  function showNotice(kind, text) {
    el('profile-notice').innerHTML = text ? noticeHtml(kind, text) : '';
  }

  function showNotConnected() {
    el('profile-sync').classList.add('hidden');
    el('mentor').classList.add('hidden');
    el('profile-status').innerHTML = '';
    el('profile-body').innerHTML = `
      <section class="glass-panel p-8 rounded-xl space-y-4 text-center">
        <span class="material-symbols-outlined text-5xl text-primary">hub</span>
        <p class="text-on-surface">Connect your GitHub account to build your developer profile.</p>
        <button id="profile-go-settings" class="${PRIMARY}">Go to Settings</button>
      </section>`;
    el('profile-go-settings').addEventListener('click', () => navigate('#/settings'));
  }

  function showStatus(data) {
    const { syncing: running, building, stuck } = progress(data);
    const button = el('profile-sync');
    button.classList.remove('hidden');
    button.textContent = data.sync ? 'Re-sync' : 'Sync now';
    button.disabled = syncing || ((running || building) && !stuck);

    el('profile-subtitle').innerHTML = `What your public GitHub says about you, from <span class="text-on-surface font-semibold">${escapeHtml(data.login)}</span>.`;
    el('profile-status').innerHTML = statusHtml(data);

    if (data.profile) {
      el('profile-body').innerHTML = profileHtml(data.profile, renderMarkdown);
    } else if (!data.sync) {
      el('profile-body').innerHTML = noticeHtml('info', 'Press Sync now to read your public repos. It takes a minute or two.');
    } else {
      el('profile-body').innerHTML = '';
    }
    el('mentor').classList.toggle('hidden', !data.profile?.judgement);
  }

  async function refresh() {
    stopPolling();
    const { ok, status, data } = await githubStatus();
    if (!alive) return;
    if (!ok) {
      el('profile-body').innerHTML = noticeHtml('error', status === 503
        ? data.error || 'GitHub is not configured on this server.'
        : "Couldn't load your profile. Reload the page to try again.");
      return;
    }
    if (!data.connected) {
      showNotConnected();
      return;
    }
    showStatus(data);
    if (shouldPoll(data)) {
      pollTimer = setTimeout(refresh, POLL_INTERVAL_MS);
    }
  }

  el('profile-sync').addEventListener('click', async () => {
    syncing = true;
    el('profile-sync').disabled = true;
    showNotice();
    const result = await githubSync();
    syncing = false;
    if (!alive) return;
    const error = syncErrorText(result);
    if (error) {
      showNotice('error', error);
    }
    refresh();
  });

  // ---------- Mentor session ----------

  let sessionId = null;
  let busy = false;
  const turns = [];

  function mentorNotice(kind, text) {
    el('mentor-notice').innerHTML = text ? noticeHtml(kind, text) : '';
  }

  function setBusy(value) {
    busy = value;
    el('mentor').querySelectorAll('button, textarea').forEach(node => {
      node.disabled = value;
    });
    el('mentor-notice').innerHTML = value
      ? noticeHtml('info', 'The mentor is thinking. This can take up to a minute.', { spinner: true })
      : '';
  }

  function showTurns() {
    el('mentor-turns').innerHTML = turns.map(turn => `
      <div class="space-y-2">
        <div class="text-on-surface-variant">${questionHtml(turn.question, renderMarkdown)}</div>
        <div class="pl-4 border-l-2 border-primary/40 text-on-surface whitespace-pre-wrap">${escapeHtml(turn.answer)}</div>
      </div>`).join('');
  }

  function showStart(label = 'Suggest my next project') {
    el('mentor-step').innerHTML = `<button id="mentor-start" class="${PRIMARY}">${escapeHtml(label)}</button>`;
    el('mentor-start').addEventListener('click', start);
  }

  function textForm({ id, prompt, placeholder, button, onSubmit, extra = '' }) {
    el('mentor-step').innerHTML = `
      <form id="${id}" class="space-y-3">
        ${prompt}
        <textarea id="${id}-text" class="${TEXTAREA}" rows="3" maxlength="${MAX_ANSWER_CHARS}" placeholder="${escapeHtml(placeholder)}"></textarea>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span id="${id}-count" class="text-xs text-on-surface-variant">0 / ${MAX_ANSWER_CHARS}</span>
          <div class="flex gap-3">
            <button type="button" id="${id}-restart" class="${OUTLINE}">Start over</button>
            <button type="submit" class="${PRIMARY}">${escapeHtml(button)}</button>
          </div>
        </div>
        ${extra}
      </form>`;
    const box = el(`${id}-text`);
    box.addEventListener('input', () => {
      el(`${id}-count`).textContent = `${box.value.length} / ${MAX_ANSWER_CHARS}`;
    });
    el(`${id}-restart`).addEventListener('click', start);
    el(id).addEventListener('submit', event => {
      event.preventDefault();
      const text = box.value.trim();
      if (!text) {
        mentorNotice('error', 'Please write an answer first.');
        return;
      }
      onSubmit(text);
    });
    box.focus();
  }

  function askQuestion(question) {
    textForm({
      id: 'mentor-answer',
      prompt: `<div class="text-lg">${questionHtml(question, renderMarkdown)}</div>`,
      placeholder: 'Your answer',
      button: 'Answer',
      onSubmit: text => send(mentorAnswer, text, question),
    });
  }

  function showSuggestions(suggestions, revisionsLeft) {
    el('mentor-suggestions').innerHTML = suggestionsHtml(suggestions, renderMarkdown);
    if (revisionsLeft > 0) {
      textForm({
        id: 'mentor-revise',
        prompt: '<p class="text-on-surface">Want something different? Tell the mentor what to change.</p>',
        placeholder: 'For example: smaller projects, or something with Rust',
        button: 'Update suggestions',
        onSubmit: text => send(mentorRevise, text, null),
        extra: `<p class="text-xs text-on-surface-variant">${revisionsLeft} change${revisionsLeft === 1 ? '' : 's'} left.</p>`,
      });
    } else {
      el('mentor-step').innerHTML = '<p class="text-on-surface-variant">No changes left for these ideas.</p>';
      el('mentor-step').insertAdjacentHTML('beforeend', `<button id="mentor-start" class="${PRIMARY} mt-3">Start a new session</button>`);
      el('mentor-start').addEventListener('click', start);
    }
  }

  function handleReply({ ok, status, data }) {
    if (!ok) {
      mentorNotice('error', data.error || 'The mentor is unavailable. Please try again.');
      if (status === 404) {
        sessionId = null;
        showStart('Start a new session');
      }
      return;
    }
    if (data.status === 'asking') {
      askQuestion(data.question);
    } else if (data.status === 'suggested') {
      showSuggestions(data.suggestions, data.revisionsLeft);
    }
  }

  async function start() {
    if (busy) return;
    sessionId = null;
    turns.length = 0;
    showTurns();
    el('mentor-suggestions').innerHTML = '';
    setBusy(true);
    const reply = await mentorStart();
    if (!alive) return;
    setBusy(false);
    if (reply.ok) sessionId = reply.data.sessionId;
    handleReply(reply);
    if (!reply.ok && reply.status !== 404) showStart();
  }

  async function send(step, text, question) {
    if (busy || !sessionId) return;
    setBusy(true);
    const reply = await step(sessionId, text);
    if (!alive) return;
    setBusy(false);
    if (reply.ok && question !== null) {
      turns.push({ question, answer: text });
      showTurns();
    }
    // On failure the form stays, with the user's text, so they can retry.
    if (reply.ok || reply.status === 404) {
      handleReply(reply);
    } else {
      mentorNotice('error', reply.data.error || 'The mentor is unavailable. Please try again.');
    }
  }

  showStart();
  refresh();

  return () => {
    alive = false;
    stopPolling();
  };
}
