import { getUserEmail, logout } from '../auth.js';
import { attachTilt } from '../utils/tilt.js';
import { navigate } from '../router.js';
import { themeToggleHtml } from '../theme/theme.js';

export function render() {
  const email = getUserEmail();
  return `
<div class="flex h-screen overflow-hidden">
  <!-- Sidebar -->
  <aside class="fixed h-screen w-[280px] left-0 top-0 bg-surface-container-lowest/80 backdrop-blur-xl border-r border-outline-variant/10 shadow-sm flex flex-col py-10 z-40 hidden lg:flex">
    <div class="px-8 mb-12">
      <h1 class="font-display-lg text-display-lg font-semibold tracking-tighter text-primary">Orion AI</h1>
      <p class="font-label-sm text-label-sm text-on-surface-variant/60 uppercase tracking-widest mt-1">Research partner</p>
    </div>
    <nav class="flex-1 px-4 space-y-2">
      <a class="flex items-center gap-3 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="chat">
        <span class="material-symbols-outlined group-hover:text-primary">chat</span><span>Chat</span>
      </a>
      <a class="flex items-center gap-3 px-4 py-3 text-primary font-bold border-r-2 border-primary bg-primary/5 rounded-lg cursor-pointer" data-nav="agents">
        <span class="material-symbols-outlined">smart_toy</span><span>Agents</span>
      </a>
      <a class="flex items-center gap-3 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="profile">
        <span class="material-symbols-outlined group-hover:text-primary">person</span><span>My Profile</span>
      </a>
      <a class="flex items-center gap-3 px-4 py-3 text-on-surface-variant font-medium hover:bg-tint/5 transition-colors duration-200 rounded-lg group cursor-pointer" data-nav="settings">
        <span class="material-symbols-outlined group-hover:text-primary">settings</span><span>Settings</span>
      </a>
    </nav>
    <div class="px-4 py-6 border-t border-outline-variant/10 space-y-2">
      <button id="agents-new-chat" class="w-full bg-primary text-on-primary py-3 px-4 rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg shadow-primary/20 hover:opacity-90 active:scale-[0.98] transition-all">
        <span class="material-symbols-outlined">add</span> New Chat
      </button>
      <div class="pt-4 space-y-1">
        <div class="flex items-center gap-3 px-4 py-2 text-on-surface-variant font-medium">
          <span class="material-symbols-outlined">account_circle</span><span class="truncate text-sm">${email}</span>
        </div>
        <div class="flex items-center justify-between px-4 py-1 text-on-surface-variant font-medium"><span>Theme</span>${themeToggleHtml()}</div>
        <a id="agents-logout" class="flex items-center gap-3 px-4 py-2 text-on-surface-variant font-medium hover:text-primary transition-colors cursor-pointer">
          <span class="material-symbols-outlined">logout</span><span>Logout</span>
        </a>
      </div>
    </div>
  </aside>

  <!-- Main Content -->
  <main class="flex-1 ml-0 lg:ml-[280px] relative overflow-y-auto custom-scrollbar bg-background">
    <div class="absolute top-0 right-0 w-[600px] h-[600px] bg-primary/5 blur-[120px] -z-10 rounded-full"></div>
    <div class="absolute bottom-0 left-0 w-[400px] h-[400px] bg-secondary/5 blur-[100px] -z-10 rounded-full"></div>
    <div class="max-w-container-max mx-auto px-margin-desktop py-12">
      <header class="mb-12">
        <h2 class="font-display-lg text-display-lg text-on-surface tracking-tight">How Orion answers</h2>
        <p class="text-on-surface-variant font-body-lg mt-2 max-w-2xl">Every message goes to the orchestrator first. It picks a specialist, and that agent can call its tools as many times as it needs before it replies. All of them run on the AI model you chose in Settings.</p>
      </header>

      <section class="mb-16">
        <h3 class="flex items-center gap-2 font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant mb-6"><span class="material-symbols-outlined text-[20px]">smart_toy</span>Agents</h3>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <article class="tilt-card glass-card rounded-2xl p-6 flex flex-col gap-4">
            <div class="flex items-center gap-4">
              <span class="w-12 h-12 rounded-xl flex items-center justify-center bg-primary/10 text-primary"><span class="material-symbols-outlined" style="font-variation-settings: 'FILL' 1;">hub</span></span>
              <h3 class="font-headline-md text-headline-md">Orchestrator</h3>
            </div>
            <p class="text-on-surface-variant">Reads your message and decides who should answer it: the researcher for facts and current events, the coder for programming.</p>
            <div class="flex flex-wrap gap-2 mt-auto"><span class="px-2 py-1 rounded bg-tint/5 text-on-surface-variant font-code text-xs">routes each message</span></div>
          </article>
          <article class="tilt-card glass-card rounded-2xl p-6 flex flex-col gap-4">
            <div class="flex items-center gap-4">
              <span class="w-12 h-12 rounded-xl flex items-center justify-center bg-secondary/10 text-secondary"><span class="material-symbols-outlined" style="font-variation-settings: 'FILL' 1;">travel_explore</span></span>
              <h3 class="font-headline-md text-headline-md">Researcher</h3>
            </div>
            <p class="text-on-surface-variant">Searches the web and Wikipedia and reads pages you link, then answers with what it found. Pages on private or internal addresses are blocked.</p>
            <div class="flex flex-wrap gap-2 mt-auto"><span class="px-2 py-1 rounded bg-tint/5 text-on-surface-variant font-code text-xs">web search</span><span class="px-2 py-1 rounded bg-tint/5 text-on-surface-variant font-code text-xs">Wikipedia</span><span class="px-2 py-1 rounded bg-tint/5 text-on-surface-variant font-code text-xs">fetch page</span></div>
          </article>
          <article class="tilt-card glass-card rounded-2xl p-6 flex flex-col gap-4">
            <div class="flex items-center gap-4">
              <span class="w-12 h-12 rounded-xl flex items-center justify-center bg-tertiary/10 text-tertiary"><span class="material-symbols-outlined" style="font-variation-settings: 'FILL' 1;">terminal</span></span>
              <h3 class="font-headline-md text-headline-md">Coder</h3>
            </div>
            <p class="text-on-surface-variant">Writes, explains and debugs code. Where Docker is available (a local install) it can run Python in a locked-down container: no network, 256 MB, 10 seconds. The hosted site has no Docker, so there it explains without running.</p>
            <div class="flex flex-wrap gap-2 mt-auto"><span class="px-2 py-1 rounded bg-tint/5 text-on-surface-variant font-code text-xs">run Python (local only)</span></div>
          </article>
        </div>
      </section>

      <section>
        <h3 class="flex items-center gap-2 font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant mb-6"><span class="material-symbols-outlined text-[20px]">forum</span>Memory</h3>
        <ul class="grid grid-cols-1 md:grid-cols-3 gap-6">
          <li class="glass-card rounded-2xl p-6">
            <h4 class="font-bold mb-2">Saved conversations</h4>
            <p class="text-on-surface-variant">Every chat is stored in your account. Open one from the chat sidebar to carry on where you left off.</p>
          </li>
          <li class="glass-card rounded-2xl p-6">
            <h4 class="font-bold mb-2">Recent context</h4>
            <p class="text-on-surface-variant">The last 20 messages of the conversation travel with each new question, so follow-ups like "and in Rust?" work.</p>
          </li>
          <li class="glass-card rounded-2xl p-6">
            <h4 class="font-bold mb-2">Summaries for long chats</h4>
            <p class="text-on-surface-variant">When a conversation gets long, older messages are condensed into a summary so the agent keeps the gist without losing the question it is working on.</p>
          </li>
        </ul>
      </section>

      <div class="mt-16 flex flex-wrap gap-4">
        <button id="agents-try" class="bg-primary text-on-primary font-semibold px-6 py-3 rounded-xl">Start a chat</button>
        <button id="agents-settings" class="border border-outline-variant/40 px-6 py-3 rounded-xl hover:bg-tint/5 transition-colors">Choose your AI model</button>
      </div>
    </div>
  </main>
</div>
  `;
}

export function init() {
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.addEventListener('click', () => navigate('#/' + el.dataset.nav));
  });
  document.getElementById('agents-logout')?.addEventListener('click', logout);
  document.getElementById('agents-new-chat')?.addEventListener('click', () => navigate('#/chat'));
  document.getElementById('agents-try')?.addEventListener('click', () => navigate('#/chat'));
  document.getElementById('agents-settings')?.addEventListener('click', () => navigate('#/settings'));
  return attachTilt(document.querySelector('main'));
}
