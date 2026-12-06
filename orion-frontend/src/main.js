import './styles.css';
import { initRouter } from './router.js';
import { toggleTheme } from './theme/theme.js';

// Every [data-theme-toggle] button on any page (theme.js themeToggleHtml).
document.addEventListener('click', (event) => {
  if (!event.target.closest('[data-theme-toggle]')) return;
  const root = document.documentElement;
  root.classList.add('theme-changing');
  toggleTheme();
  document.dispatchEvent(new Event('orion:themechange'));
  setTimeout(() => root.classList.remove('theme-changing'), 350);
});

document.addEventListener('DOMContentLoaded', () => {
  initRouter();
});
