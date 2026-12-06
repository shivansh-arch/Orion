import { getUserEmail, logout } from '../auth.js';
import { hashParams, navigate } from '../router.js';
import {
  currentAccount, getAiSettings, githubConnect, githubDisconnect, githubStatus, linkProvider, removeAiSettings, saveAiSettings, signInProviders, unlinkProvider,
} from '../api.js';
import { AI_PROVIDERS, aiFormError, providerInfo, savedAiLabel } from '../utils/aiSettingsView.js';
import { escapeHtml } from '../utils/html.js';
import { connectErrorMessage, isGithubAuthorizeUrl, noticeHtml } from '../utils/githubView.js';
import { setThemeChoice, themeChoice, themeToggleHtml } from '../theme/theme.js';
import {
  SUCCESS_REASONS, isProviderAuthorizeUrl, providerLabel, signInMessage, signInMethodsHtml,
} from '../utils/signInView.js';

export function render() {
  const email = escapeHtml(getUserEmail());
  return `
<div class="flex h-screen overflow-hidden">
  <!-- Sidebar -->
  <aside class="fixed h-screen w-[280px] left-0 top-0 bg-surface-container-lowest/80 backdrop-blur-xl border-r border-outline-variant/10 shadow-sm flex flex-col py-margin-desktop z-40 hidden lg:flex">
    <div class="px-8 mb-12">
      <div class="font-display-lg text-display-lg font-semibold tracking-tighter text-primary">Orion AI</div>
      <div class="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-widest mt-1 opacity-60">Computational Elegance</div>
    </div>
    <nav class="flex-1 px-4 space-y-1">
      <a class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="chat">
        <span class="material-symbols-outlined group-hover:text-primary">dashboard</span><span>Dashboard</span>
      </a>
      <a class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="agents">
        <span class="material-symbols-outlined group-hover:text-primary">smart_toy</span><span>Agents</span>
      </a>
      <a class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="agents">
        <span class="material-symbols-outlined group-hover:text-primary">memory</span><span>Memory</span>
      </a>
      <a class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="agents">
        <span class="material-symbols-outlined group-hover:text-primary">build</span><span>Tools</span>
      </a>
      <a class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="profile">
        <span class="material-symbols-outlined group-hover:text-primary">person</span><span>My Profile</span>
      </a>
      <a class="flex items-center gap-4 px-4 py-3 text-primary font-bold border-r-2 border-primary bg-tint/5 rounded-lg group cursor-pointer" data-nav="settings">
        <span class="material-symbols-outlined">settings</span><span>Settings</span>
      </a>
    </nav>
    <div class="mt-auto px-4 space-y-1 border-t border-outline-variant/10 pt-6">
      <div class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium">
        <span class="material-symbols-outlined">account_circle</span><span class="truncate text-sm">${email}</span>
      </div>
      <div class="flex items-center justify-between px-4 py-1 text-on-surface-variant font-medium"><span>Theme</span>${themeToggleHtml()}</div>
      <a id="settings-logout" class="flex items-center gap-4 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg cursor-pointer">
        <span class="material-symbols-outlined">logout</span><span>Logout</span>
      </a>
    </div>
  </aside>

  <!-- Main Content -->
  <main class="flex-1 ml-0 lg:ml-[280px] overflow-y-auto px-margin-desktop py-margin-desktop bg-transparent scroll-smooth custom-scrollbar">
    <div class="max-w-4xl mx-auto space-y-12 pb-32">
      <header class="space-y-2">
        <h1 class="font-display-lg text-display-lg text-on-surface">Configuration</h1>
        <p class="text-on-surface-variant font-body-lg">Refine your interface and computational parameters.</p>
      </header>

      <!-- Profile Section -->
      <section class="glass-panel p-8 rounded-xl space-y-8">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-6">
            <div class="w-24 h-24 rounded-full overflow-hidden border-2 border-primary/20 bg-surface-container flex items-center justify-center">
              <span class="material-symbols-outlined text-4xl text-primary">account_circle</span>
            </div>
            <div>
              <h3 class="font-headline-md text-headline-md text-on-surface">${email.split('@')[0]}</h3>
              <p class="text-on-surface-variant font-body-md">${email}</p>
            </div>
          </div>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="space-y-2 col-span-2">
            <label class="text-label-sm uppercase tracking-wider text-on-surface-variant opacity-60">Email System Address</label>
            <input class="w-full bg-surface-container-lowest border border-outline-variant/30 focus:border-primary/50 focus:ring-0 rounded-lg px-4 py-3 text-on-surface outline-none transition-all font-body-md" type="email" value="${email}" readonly />
          </div>
        </div>
      </section>

      <!-- AI model: the user's own provider, model and API key -->
      <section class="glass-panel p-8 rounded-xl space-y-6">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">psychology</span>
          <h2 class="font-headline-md text-headline-md">AI model</h2>
        </div>
        <p class="text-on-surface-variant font-body-md">Orion runs on your own AI account. Pick a provider, the model to use and paste your API key. Orion tests it with two tiny calls before saving, stores it encrypted, and never shows it again.</p>
        <div id="ai-notice" class="space-y-3"></div>
        <p id="ai-status" class="text-on-surface-variant font-body-md">Loading…</p>
        <form id="ai-form" class="grid gap-4 md:grid-cols-2" autocomplete="off">
          <label class="flex flex-col gap-2">
            <span class="font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant">Provider</span>
            <select id="ai-provider" class="bg-surface-container-low border border-outline-variant/30 rounded-lg px-4 py-2 text-on-surface">
              ${AI_PROVIDERS.map((p) => `<option value="${p.id}">${p.label}</option>`).join('')}
            </select>
          </label>
          <label class="flex flex-col gap-2">
            <span class="font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant">Model ID</span>
            <input id="ai-model" list="ai-model-suggestions" spellcheck="false" placeholder="Model ID from your provider" class="bg-surface-container-low border border-outline-variant/30 rounded-lg px-4 py-2 text-on-surface" />
            <datalist id="ai-model-suggestions"></datalist>
          </label>
          <label class="flex flex-col gap-2 md:col-span-2">
            <span class="font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant">API key</span>
            <input id="ai-key" type="password" autocomplete="off" spellcheck="false" placeholder="Paste your API key" class="bg-surface-container-low border border-outline-variant/30 rounded-lg px-4 py-2 text-on-surface" />
            <a id="ai-key-link" target="_blank" rel="noopener noreferrer" class="text-primary text-sm hover:underline"></a>
          </label>
          <div class="flex gap-3 md:col-span-2">
            <button id="ai-save" type="submit" class="${PRIMARY}">Test &amp; save</button>
            <button id="ai-remove" type="button" class="${DANGER} hidden">Remove</button>
          </div>
        </form>
      </section>

      <!-- Sign-in methods: password, Google, GitHub -->
      <section class="glass-panel p-8 rounded-xl space-y-6">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">key</span>
          <h2 class="font-headline-md text-headline-md">Sign-in methods</h2>
        </div>
        <p class="text-on-surface-variant font-body-md">Ways you can sign in to this account. Connecting Google or GitHub here lets you use "Continue with Google / GitHub" on the login page.</p>
        <div id="signin-notice" class="space-y-3"></div>
        <div id="signin-body" class="text-on-surface-variant">Loading…</div>
      </section>

      <!-- GitHub Section -->
      <section class="glass-panel p-8 rounded-xl space-y-6">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">hub</span>
          <h2 class="font-headline-md text-headline-md">GitHub</h2>
        </div>
        <p class="text-on-surface-variant font-body-md">Connect GitHub so Orion can read your public repos, build your developer profile and suggest your next project. Orion asks for no extra permissions: it sees only what is already public.</p>
        <div id="github-notice" class="space-y-3"></div>
        <div id="github-body" class="text-on-surface-variant">Loading…</div>
      </section>

      <!-- Appearance: light, dark, or follow the device (src/theme/theme.js) -->
      <section class="glass-panel p-8 rounded-xl space-y-6">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">palette</span>
          <h2 class="font-headline-md text-headline-md">Appearance</h2>
        </div>
        <p class="text-on-surface-variant">Choose how Orion looks on this device. The sun/moon button in the sidebar switches it too.</p>
        <div id="appearance-options" class="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button type="button" data-theme-choice="dark" aria-pressed="false" class="theme-choice glass-card p-5 rounded-xl flex flex-col gap-4 text-left">
            <span class="block w-full aspect-video rounded-lg border border-outline-variant/30" style="background:#131313"><span class="block m-2 w-1/2 h-2 rounded-full" style="background:#c0c1ff66"></span></span>
            <span class="flex items-center justify-between font-medium"><span class="flex items-center gap-2"><span class="material-symbols-outlined text-[20px]">dark_mode</span>Dark</span><span class="theme-choice-check material-symbols-outlined text-primary text-[20px]">check_circle</span></span>
          </button>
          <button type="button" data-theme-choice="light" aria-pressed="false" class="theme-choice glass-card p-5 rounded-xl flex flex-col gap-4 text-left">
            <span class="block w-full aspect-video rounded-lg border border-outline-variant/30" style="background:#fbf8fd"><span class="block m-2 w-1/2 h-2 rounded-full" style="background:#494bd666"></span></span>
            <span class="flex items-center justify-between font-medium"><span class="flex items-center gap-2"><span class="material-symbols-outlined text-[20px]">light_mode</span>Light</span><span class="theme-choice-check material-symbols-outlined text-primary text-[20px]">check_circle</span></span>
          </button>
          <button type="button" data-theme-choice="system" aria-pressed="false" class="theme-choice glass-card p-5 rounded-xl flex flex-col gap-4 text-left">
            <span class="block w-full aspect-video rounded-lg border border-outline-variant/30" style="background:linear-gradient(135deg,#131313 50%,#fbf8fd 50%)"></span>
            <span class="flex items-center justify-between font-medium"><span class="flex items-center gap-2"><span class="material-symbols-outlined text-[20px]">contrast</span>System</span><span class="theme-choice-check material-symbols-outlined text-primary text-[20px]">check_circle</span></span>
          </button>
        </div>
      </section>

      <!-- Notifications Section -->
      <section class="glass-panel p-8 rounded-xl space-y-6">
        <div class="flex items-center gap-3 mb-2">
          <span class="material-symbols-outlined text-primary">notifications_active</span>
          <h2 class="font-headline-md text-headline-md">Notifications</h2>
        </div>
        <div class="space-y-4">
          <div class="flex items-center justify-between py-4 border-b border-outline-variant/10">
            <div><p class="font-medium text-on-surface">Agent Activity Alerts</p><p class="text-body-md text-on-surface-variant opacity-70">Receive notifications when an agent completes a task.</p></div>
            <input checked class="custom-switch" type="checkbox" />
          </div>
          <div class="flex items-center justify-between py-4 border-b border-outline-variant/10">
            <div><p class="font-medium text-on-surface">Compute Usage Reports</p><p class="text-body-md text-on-surface-variant opacity-70">Weekly summaries of usage across projects.</p></div>
            <input checked class="custom-switch" type="checkbox" />
          </div>
          <div class="flex items-center justify-between py-4">
            <div><p class="font-medium text-on-surface">Security & API Logs</p><p class="text-body-md text-on-surface-variant opacity-70">Immediate notification for new API key creation or IP changes.</p></div>
            <input class="custom-switch" type="checkbox" />
          </div>
        </div>
      </section>

      <!-- Keyboard Shortcuts -->
      <section class="space-y-6">
        <div class="flex items-center gap-3">
          <span class="material-symbols-outlined text-primary">keyboard</span>
          <h2 class="font-headline-md text-headline-md">Keyboard Shortcuts</h2>
        </div>
        <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div class="glass-card p-4 rounded-xl flex flex-col justify-between h-32">
            <p class="text-label-sm text-on-surface-variant opacity-70">Command Bar</p>
            <div class="flex gap-1">
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">⌘</kbd>
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">K</kbd>
            </div>
          </div>
          <div class="glass-card p-4 rounded-xl flex flex-col justify-between h-32">
            <p class="text-label-sm text-on-surface-variant opacity-70">New Agent</p>
            <div class="flex gap-1">
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">⌘</kbd>
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">N</kbd>
            </div>
          </div>
          <div class="glass-card p-4 rounded-xl flex flex-col justify-between h-32">
            <p class="text-label-sm text-on-surface-variant opacity-70">Focus Sidebar</p>
            <div class="flex gap-1">
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">⌘</kbd>
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">\</kbd>
            </div>
          </div>
          <div class="glass-card p-4 rounded-xl flex flex-col justify-between h-32">
            <p class="text-label-sm text-on-surface-variant opacity-70">Global Search</p>
            <div class="flex gap-1">
              <kbd class="px-2 py-1 bg-surface-container-high border border-outline-variant/30 rounded font-code text-xs">/</kbd>
            </div>
          </div>
        </div>
      </section>

      <!-- Danger Zone -->
      <section class="border-t border-outline-variant/20 pt-12">
        <div class="glass-panel p-8 rounded-xl border-error/30 bg-error-container/5 space-y-6">
          <div>
            <h3 class="font-headline-md text-headline-md text-error">Danger Zone</h3>
            <p class="text-on-surface-variant font-body-md mt-1">Irreversible administrative actions.</p>
          </div>
          <div class="flex items-center justify-between">
            <div><p class="font-medium text-on-surface">Log Out</p><p class="text-body-md text-on-surface-variant opacity-70">Sign out of your Orion account.</p></div>
            <button id="danger-logout" class="px-6 py-2 border border-outline-variant/30 hover:border-error hover:text-error rounded-lg font-medium transition-all">Sign Out</button>
          </div>
        </div>
      </section>

      <footer class="w-full py-gutter flex flex-col md:flex-row justify-between items-center border-t border-outline-variant/10 text-on-surface-variant font-label-sm text-label-sm">
        <p>© 2024 Orion AI. Engineered for Intelligence.</p>
        <div class="flex gap-6 mt-4 md:mt-0">
          <a class="hover:text-primary transition-colors" href="#">Privacy</a>
          <a class="hover:text-primary transition-colors" href="#">Terms</a>
          <a class="hover:text-primary transition-colors" href="#">Status</a>
        </div>
      </footer>
    </div>
  </main>
</div>
  `;
}

export function init() {
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => navigate('#/' + el.dataset.nav));
  });
  document.getElementById('settings-logout')?.addEventListener('click', logout);
  document.getElementById('danger-logout')?.addEventListener('click', logout);
  initAppearance();
  initAiModel();
  initSignInMethods();
  return initGithub();
}

function initAiModel() {
  const form = document.getElementById('ai-form');
  const provider = document.getElementById('ai-provider');
  const model = document.getElementById('ai-model');
  const key = document.getElementById('ai-key');
  const save = document.getElementById('ai-save');
  const remove = document.getElementById('ai-remove');
  const status = document.getElementById('ai-status');
  const notice = document.getElementById('ai-notice');
  const suggestions = document.getElementById('ai-model-suggestions');
  const keyLink = document.getElementById('ai-key-link');

  function show(kind, text) {
    notice.innerHTML = text ? noticeHtml(kind, text) : '';
  }

  function showSaved(settings) {
    status.innerHTML = savedAiLabel(settings);
    remove.classList.toggle('hidden', !settings.configured);
  }

  // Suggestions and the "get a key" link follow the chosen provider.
  function showProvider() {
    const info = providerInfo(provider.value);
    suggestions.innerHTML = info.suggestions.map((id) => `<option value="${escapeHtml(id)}"></option>`).join('');
    keyLink.href = info.keyUrl;
    keyLink.textContent = `Get a ${info.label} API key`;
  }

  provider.addEventListener('change', showProvider);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const settings = { provider: provider.value, model: model.value.trim(), apiKey: key.value.trim() };
    const invalid = aiFormError(settings);
    if (invalid) {
      show('error', invalid);
      return;
    }
    save.disabled = true;
    show('info', 'Testing your key…');
    const { ok, data } = await saveAiSettings(settings.provider, settings.model, settings.apiKey);
    save.disabled = false;
    if (ok) {
      key.value = '';
      show('info', 'Your key works and is saved. Orion will use it for your chats and the mentor.');
      showSaved(data);
      return;
    }
    show('error', data.error || "Couldn't save your key. Please try again.");
  });

  remove.addEventListener('click', async () => {
    remove.disabled = true;
    const { ok, data } = await removeAiSettings();
    remove.disabled = false;
    if (ok) {
      show('info', 'Your API key was removed from Orion.');
      showSaved(data);
      return;
    }
    show('error', data.error || "Couldn't remove your key. Please try again.");
  });

  (async () => {
    const { ok, data } = await getAiSettings();
    if (!ok) {
      status.textContent = "Couldn't load your AI model settings.";
      showProvider();
      return;
    }
    if (data.configured) {
      provider.value = data.provider;
      model.value = data.model;
    } else {
      model.value = providerInfo(provider.value).suggestions[0] || '';
    }
    showProvider();
    showSaved(data);
  })();
}

function initSignInMethods() {
  const notice = document.getElementById('signin-notice');
  const body = document.getElementById('signin-body');

  function show(kind, text) {
    notice.innerHTML = noticeHtml(kind, text);
  }

  const reason = hashParams(window.location.hash).get('signin');
  const message = signInMessage(reason);
  if (message) {
    show(SUCCESS_REASONS.has(reason) ? 'info' : 'error', message);
    // Drop the flag so a reload does not show the banner again.
    history.replaceState(null, '', '#/settings');
  }

  async function load() {
    const [account, providers] = await Promise.all([currentAccount(), signInProviders()]);
    if (!account.ok) {
      body.textContent = "Couldn't load your sign-in methods.";
      return;
    }
    body.innerHTML = signInMethodsHtml(account.data, providers);

    body.querySelectorAll('[data-link]').forEach((button) => {
      button.addEventListener('click', async () => {
        const provider = button.dataset.link;
        button.disabled = true;
        const { ok, data } = await linkProvider(provider);
        if (ok && isProviderAuthorizeUrl(provider, data.url)) {
          window.location.assign(data.url);
          return;
        }
        button.disabled = false;
        show('error', data.error || `Couldn't start connecting ${providerLabel(provider)}. Please try again.`);
      });
    });

    body.querySelectorAll('[data-unlink]').forEach((button) => {
      button.addEventListener('click', async () => {
        const provider = button.dataset.unlink;
        button.disabled = true;
        const { ok, data } = await unlinkProvider(provider);
        if (ok) {
          show('info', signInMessage('unlinked'));
          await load();
          return;
        }
        button.disabled = false;
        show('error', data.error || `Couldn't disconnect ${providerLabel(provider)}. Please try again.`);
      });
    });
  }

  load();
}

const BUTTON = 'px-6 py-2 rounded-lg font-medium transition-all disabled:opacity-50';
const PRIMARY = `${BUTTON} bg-primary text-on-primary hover:opacity-90`;
const OUTLINE = `${BUTTON} border border-outline-variant/30 hover:border-primary hover:text-primary`;
const DANGER = `${BUTTON} border border-error/50 text-error hover:bg-error/10`;

function initGithub() {
  const notice = document.getElementById('github-notice');
  const body = document.getElementById('github-body');
  let alive = true;

  const connectError = connectErrorMessage(hashParams(window.location.hash).get('github'));
  if (connectError) {
    notice.innerHTML = noticeHtml('error', connectError);
    // Drop the flag so a reload does not show the banner again.
    history.replaceState(null, '', '#/settings');
  }

  function showError(text) {
    notice.innerHTML = noticeHtml('error', text);
  }

  function showDisconnected() {
    body.innerHTML = `
      <div class="flex items-center justify-between gap-4">
        <p>Not connected.</p>
        <button id="github-connect" class="${PRIMARY}">Connect GitHub</button>
      </div>`;
    const button = document.getElementById('github-connect');
    button.addEventListener('click', async () => {
      button.disabled = true;
      const { ok, data } = await githubConnect();
      if (ok && isGithubAuthorizeUrl(data.url)) {
        window.location.assign(data.url);
        return;
      }
      button.disabled = false;
      showError(data.error || "Couldn't start the GitHub connection. Please try again.");
    });
  }

  function showConnected(login) {
    body.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-4">
        <p>Connected as <span class="font-semibold text-on-surface">${escapeHtml(login)}</span></p>
        <div class="flex gap-3">
          <button id="github-profile" class="${OUTLINE}">View my profile</button>
          <button id="github-disconnect" class="${DANGER}">Disconnect</button>
        </div>
      </div>
      <div id="github-confirm" class="hidden mt-4 p-4 rounded-lg border border-error/40 bg-error-container/10 space-y-3">
        <p class="text-on-surface">Disconnect GitHub? Orion will delete your synced repos, commits, profile and mentor sessions. You can connect again later.</p>
        <div class="flex gap-3">
          <button id="github-confirm-yes" class="${DANGER}">Yes, disconnect</button>
          <button id="github-confirm-no" class="${OUTLINE}">Cancel</button>
        </div>
      </div>`;
    const confirmBox = document.getElementById('github-confirm');
    const yes = document.getElementById('github-confirm-yes');
    document.getElementById('github-profile').addEventListener('click', () => navigate('#/profile'));
    document.getElementById('github-disconnect').addEventListener('click', () => confirmBox.classList.remove('hidden'));
    document.getElementById('github-confirm-no').addEventListener('click', () => confirmBox.classList.add('hidden'));
    yes.addEventListener('click', async () => {
      yes.disabled = true;
      const { ok, data } = await githubDisconnect();
      if (!alive) return;
      if (ok) {
        notice.innerHTML = noticeHtml('info', 'GitHub disconnected and your synced data was deleted.');
        showDisconnected();
      } else {
        yes.disabled = false;
        showError(data.error || "Couldn't disconnect. Please try again.");
      }
    });
  }

  (async () => {
    const { ok, status, data } = await githubStatus();
    if (!alive) return;
    if (status === 503) {
      body.innerHTML = `<p>${escapeHtml(data.error || 'GitHub is not configured on this server.')}</p>`;
    } else if (!ok) {
      body.innerHTML = `<p>${escapeHtml("Couldn't load your GitHub connection. Reload to try again.")}</p>`;
    } else if (data.connected) {
      showConnected(data.login);
    } else {
      showDisconnected();
    }
  })();

  return () => {
    alive = false;
  };
}

function initAppearance() {
  const options = document.getElementById('appearance-options');
  if (!options) return;

  function showChoice() {
    const choice = themeChoice();
    for (const button of options.querySelectorAll('[data-theme-choice]')) {
      const selected = button.dataset.themeChoice === choice;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('ring-2', selected);
      button.classList.toggle('ring-primary', selected);
    }
  }

  options.addEventListener('click', (event) => {
    const button = event.target.closest('[data-theme-choice]');
    if (!button) return;
    setThemeChoice(button.dataset.themeChoice);
    showChoice();
  });

  // The sidebar toggle (main.js) changes the theme too; drop the listener once this page is gone.
  function onThemeChange() {
    if (!document.body.contains(options)) {
      document.removeEventListener('orion:themechange', onThemeChange);
      return;
    }
    showChoice();
  }
  document.addEventListener('orion:themechange', onThemeChange);
  showChoice();
}
