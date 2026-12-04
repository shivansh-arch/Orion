// "Continue with Google / GitHub": messages and the Settings rows.
// The reason in "?signin=<reason>" comes from the URL, so it only picks one of
// these fixed messages and is never shown itself.

const MESSAGES = {
  email_taken: 'This email already has an Orion account. Log in with your password, then connect it in Settings.',
  already_linked: 'That account is already linked to another Orion user.',
  unverified_email: "Your email with that provider isn't verified, so Orion can't use it.",
  cancelled: 'Sign-in was cancelled.',
  error: 'Sign-in failed. Please try again.',
  linked: 'Sign-in method connected.',
  unlinked: 'Sign-in method removed.',
};

export const SUCCESS_REASONS = new Set(['linked', 'unlinked']);

const LABELS = { google: 'Google', github: 'GitHub' };

// Only ever send the browser to the provider's own consent page.
const AUTHORIZE_PAGES = {
  google: 'https://accounts.google.com/o/oauth2/v2/auth',
  github: 'https://github.com/login/oauth/authorize',
};

export function signInMessage(reason) {
  if (!reason || !Object.hasOwn(MESSAGES, reason)) return null;
  return MESSAGES[reason];
}

export function providerLabel(provider) {
  return Object.hasOwn(LABELS, provider) ? LABELS[provider] : 'that provider';
}

export function isProviderAuthorizeUrl(provider, url) {
  if (!Object.hasOwn(AUTHORIZE_PAGES, provider) || typeof url !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return `${parsed.origin}${parsed.pathname}` === AUTHORIZE_PAGES[provider];
}

const BUTTON = 'px-6 py-2 rounded-lg font-medium transition-all disabled:opacity-50';
const LINK = `${BUTTON} bg-primary text-on-primary hover:opacity-90`;
const UNLINK = `${BUTTON} border border-error/50 text-error hover:bg-error/10`;

function row(name, status, action = '') {
  return `
    <div class="flex flex-wrap items-center justify-between gap-4 py-3 border-b border-outline-variant/10 last:border-0">
      <div>
        <p class="font-semibold text-on-surface">${name}</p>
        <p class="text-sm text-on-surface-variant">${status}</p>
      </div>
      ${action}
    </div>`;
}

// `me` is GET /auth/me; `configured` is GET /auth/providers. Every string here
// is fixed: provider names are checked against LABELS, nothing from the user is inserted.
export function signInMethodsHtml(me, configured) {
  const linked = (me.identities || []).filter((p) => Object.hasOwn(LABELS, p));
  const shown = [...new Set([...configured.filter((p) => Object.hasOwn(LABELS, p)), ...linked])];

  const rows = [row('Password', me.hasPassword ? 'Set' : 'Not set')];
  for (const provider of shown) {
    const label = LABELS[provider];
    rows.push(linked.includes(provider)
      ? row(label, 'Connected', `<button class="${UNLINK}" data-unlink="${provider}">Disconnect</button>`)
      : row(label, 'Not connected', `<button class="${LINK}" data-link="${provider}">Connect</button>`));
  }
  return rows.join('');
}
