// Runs before the page paints (a plain script in <head>), so a light-mode
// visitor never sees a dark flash. Same rule as src/theme/theme.js.
(function () {
  var stored = null;
  try {
    stored = localStorage.getItem('orion-theme');
  } catch (e) {
    // Storage blocked: follow the system setting.
  }
  var dark = stored === 'light' || stored === 'dark'
    ? stored === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches;
  var root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
})();
