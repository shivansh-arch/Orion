import { clearLegacyToken, isAuthenticated, loadSession } from './auth.js';

let currentCleanup = null;

const routes = {
  '': { load: () => import('./pages/landing.js'), protected: false },
  '#/': { load: () => import('./pages/landing.js'), protected: false },
  '#/login': { load: () => import('./pages/auth.js'), protected: false, mode: 'login' },
  '#/signup': { load: () => import('./pages/auth.js'), protected: false, mode: 'signup' },
  '#/chat': { load: () => import('./pages/chat.js'), protected: true },
  '#/settings': { load: () => import('./pages/settings.js'), protected: true },
  '#/agents': { load: () => import('./pages/agents.js'), protected: true },
  '#/profile': { load: () => import('./pages/profile.js'), protected: true },
};

// "#/settings?github=error" is still the settings page.
export function routePath(hash) {
  return (hash || '').split('?')[0];
}

export function hashParams(hash) {
  const query = (hash || '').split('?')[1] || '';
  return new URLSearchParams(query);
}

export function navigate(hash) {
  window.location.hash = hash;
}

// Asks the server who is logged in once, before the first page is chosen.
export async function initRouter() {
  clearLegacyToken();
  await loadSession();
  window.addEventListener('hashchange', handleRoute);
  handleRoute();
}

async function handleRoute() {
  const hash = routePath(window.location.hash);
  const route = routes[hash] || routes[''];

  if (route.protected && !isAuthenticated()) {
    window.location.hash = '#/login';
    return;
  }

  if ((hash === '#/login' || hash === '#/signup') && isAuthenticated()) {
    window.location.hash = '#/chat';
    return;
  }

  // Cleanup previous page
  if (currentCleanup && typeof currentCleanup === 'function') {
    currentCleanup();
    currentCleanup = null;
  }

  const app = document.getElementById('app');
  const mod = await route.load();
  app.innerHTML = mod.render(route.mode);
  if (mod.init) {
    currentCleanup = mod.init(route.mode);
  }
}
