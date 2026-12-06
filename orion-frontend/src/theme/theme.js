// Light/dark mode. public/theme-init.js applies the saved or system theme
// before the first paint; this module switches it afterwards.

export const THEME_KEY = 'orion-theme';

// A saved choice wins; otherwise follow the system setting.
export function preferredTheme({ stored, systemDark }) {
  if (stored === 'light' || stored === 'dark') return stored;
  return systemDark ? 'dark' : 'light';
}

function defaults() {
  return {
    root: globalThis.document?.documentElement,
    storage: globalThis.localStorage,
    systemDark: () => globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true,
  };
}

function stored(storage) {
  try {
    return storage?.getItem(THEME_KEY) ?? null;
  } catch {
    return null;
  }
}

export function currentTheme({ root } = defaults()) {
  return root?.classList.contains('dark') ? 'dark' : 'light';
}

export function applyTheme(theme, { root, storage } = defaults()) {
  root.classList.toggle('dark', theme === 'dark');
  // Native controls (scrollbars, date pickers) follow the theme too.
  root.style.colorScheme = theme;
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked (private mode); the switch still works for this visit.
  }
}

export function toggleTheme(env = defaults()) {
  const next = currentTheme(env) === 'dark' ? 'light' : 'dark';
  applyTheme(next, env);
  return next;
}

// One handler for every toggle on every page (main.js), so pages only add the markup.
export function themeToggleHtml(extraClasses = '') {
  return `<button type="button" data-theme-toggle aria-label="Switch between light and dark mode" title="Switch between light and dark mode" class="theme-toggle ${extraClasses}">`
    + '<span class="material-symbols-outlined theme-icon-dark">light_mode</span>'
    + '<span class="material-symbols-outlined theme-icon-light">dark_mode</span>'
    + '</button>';
}

// What Settings shows as selected: an explicit choice, or "system".
export function themeChoice(env = defaults()) {
  const value = stored(env.storage);
  return value === 'light' || value === 'dark' ? value : 'system';
}

// "system" forgets the saved choice and follows the device again.
export function setThemeChoice(choice, env = defaults()) {
  if (choice === 'light' || choice === 'dark') {
    applyTheme(choice, env);
    return;
  }
  try {
    env.storage?.removeItem(THEME_KEY);
  } catch {
    // Storage blocked: nothing was saved to forget.
  }
  const theme = env.systemDark() ? 'dark' : 'light';
  env.root.classList.toggle('dark', theme === 'dark');
  env.root.style.colorScheme = theme;
}
