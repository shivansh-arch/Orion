// The app shell shared by Chat, Agents, My Profile and Settings: one sidebar,
// one phone bar and the space backdrop, so every page looks and behaves the same.
import { logout } from '../auth.js';
import { navigate } from '../router.js';
import { themeToggleHtml } from '../theme/theme.js';
import { escapeHtml } from '../utils/html.js';
import { startStarfield } from '../utils/starfield.js';

export const NAV_ITEMS = [
  { id: 'chat', label: 'Chat', icon: 'forum' },
  { id: 'agents', label: 'Agents', icon: 'smart_toy' },
  { id: 'profile', label: 'My Profile', icon: 'person' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

// Orion's stick figure, in the same order as constellation.js:
// Betelgeuse, Rigel, Bellatrix, Saiph, Alnitak, Alnilam, Mintaka, Meissa.
const MARK_STARS = [[6.5, 6], [18, 20.5], [17, 7], [8, 21], [10.2, 13.2], [12, 12.6], [13.8, 12], [12, 2.6]];
const MARK_LINES = [[7, 0], [7, 2], [0, 2], [0, 4], [2, 6], [4, 5], [5, 6], [4, 3], [6, 1]];

export function orionMarkSvg(size = 28) {
  const lines = MARK_LINES.map(([a, b]) => {
    const [x1, y1] = MARK_STARS[a];
    const [x2, y2] = MARK_STARS[b];
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`;
  }).join('');
  const stars = MARK_STARS.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i < 2 ? 1.9 : 1.3}" />`).join('');
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" class="orion-mark">`
    + `<g stroke="currentColor" stroke-width="0.8" stroke-opacity="0.45">${lines}</g>`
    + `<g fill="currentColor">${stars}</g></svg>`;
}

function navLink(item, active) {
  const current = item.id === active ? ' aria-current="page"' : '';
  return `<a class="nav-item" data-nav="${item.id}"${current}>`
    + `<span class="material-symbols-outlined">${item.icon}</span><span>${item.label}</span></a>`;
}

// middle: extra content between New chat and the pages (the chat's conversation list).
export function sidebarHtml({ active, email, middle = '' }) {
  const safeEmail = escapeHtml(email);
  const initial = escapeHtml((String(email || '?').trim()[0] || '?').toUpperCase());
  return `
<aside id="app-sidebar" class="app-sidebar fixed inset-y-0 left-0 w-[280px] z-40 hidden lg:flex flex-col py-6">
  <div class="px-6 mb-6 flex items-center gap-3 text-primary">
    ${orionMarkSvg(30)}
    <div>
      <div class="font-display-lg text-[22px] leading-none font-semibold tracking-tight text-on-surface">Orion</div>
      <div class="text-[11px] uppercase tracking-[0.2em] text-on-surface-variant mt-1">Research partner</div>
    </div>
  </div>
  <div class="px-4 mb-4">
    <button id="new-chat-btn" type="button" class="new-chat-btn w-full py-3 px-4 rounded-xl font-semibold flex items-center justify-center gap-2">
      <span class="material-symbols-outlined text-xl">add</span> New chat
    </button>
  </div>
  ${middle || '<div class="flex-1"></div>'}
  <nav class="px-3 space-y-1 pt-3 border-t border-outline-variant/20" aria-label="Pages">
    ${NAV_ITEMS.map((item) => navLink(item, active)).join('\n    ')}
  </nav>
  <div class="user-card mx-3 mt-3 p-3 rounded-2xl flex items-center gap-3">
    <span class="avatar w-9 h-9 rounded-full flex items-center justify-center font-semibold text-on-primary flex-shrink-0">${initial}</span>
    <span class="text-sm text-on-surface-variant truncate flex-1" title="${safeEmail}">${safeEmail}</span>
    ${themeToggleHtml('w-9 h-9 flex-shrink-0')}
    <button id="logout-btn" type="button" aria-label="Log out" title="Log out" class="theme-toggle w-9 h-9 flex-shrink-0">
      <span class="material-symbols-outlined">logout</span>
    </button>
  </div>
</aside>`;
}

export function mobileNavHtml(active) {
  const [first, second, third, fourth] = NAV_ITEMS.map((item) => {
    const current = item.id === active ? ' aria-current="page"' : '';
    return `<button type="button" class="mobile-nav-item" data-nav="${item.id}"${current}>`
      + `<span class="material-symbols-outlined">${item.icon}</span><span>${item.label.replace('My ', '')}</span></button>`;
  });
  return `
<nav class="mobile-nav lg:hidden fixed bottom-0 inset-x-0 h-16 flex items-center justify-around px-2 z-50" aria-label="Pages">
  ${first}${second}
  <button id="mobile-new-chat" type="button" aria-label="New chat" class="new-chat-btn w-12 h-12 -mt-8 rounded-full flex items-center justify-center">
    <span class="material-symbols-outlined">add</span>
  </button>
  ${third}${fourth}
</nav>`;
}

export function spaceBackdropHtml() {
  return '<div class="app-sky fixed inset-0 -z-20 pointer-events-none" aria-hidden="true"></div>'
    + '<canvas id="app-space" class="fixed inset-0 w-full h-full -z-10 pointer-events-none" aria-hidden="true"></canvas>';
}

// Wires the shell's controls and starts the starfield. Returns the cleanup
// the router runs when you leave the page.
export function initShell({ onNewChat } = {}) {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => navigate(`#/${el.dataset.nav}`));
  });
  document.getElementById('logout-btn')?.addEventListener('click', logout);
  const newChat = onNewChat || (() => navigate('#/chat'));
  document.getElementById('new-chat-btn')?.addEventListener('click', newChat);
  document.getElementById('mobile-new-chat')?.addEventListener('click', newChat);
  const canvas = document.getElementById('app-space');
  return canvas ? startStarfield(canvas) : () => {};
}
