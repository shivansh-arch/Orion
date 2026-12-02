// The session lives in an httpOnly cookie that page scripts can't read, so the
// app asks the server who is logged in (GET /auth/me) and keeps that answer here.

const LEGACY_TOKEN_KEY = 'orion_jwt';

let user = null;

export function setSession(next) {
  user = next ? { id: next.id, email: next.email } : null;
}

export function currentUser() {
  return user;
}

export function isAuthenticated() {
  return user !== null;
}

export function getUserEmail() {
  return user ? user.email || '' : '';
}

// Anything but a 200 (including the server being down) counts as logged out.
export async function loadSession(fetchImpl = fetch) {
  try {
    const res = await fetchImpl('/auth/me');
    setSession(res.ok ? await res.json() : null);
  } catch {
    setSession(null);
  }
  return user;
}

// Older versions kept the token in localStorage; it is useless now, so drop it.
export function clearLegacyToken(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // Storage can be blocked (private mode); there is then nothing to clear.
  }
}

// Forget the session locally, with no network call: used when the server
// already said 401, so asking it to log out again could loop.
export function endSession() {
  setSession(null);
  if (typeof window !== 'undefined') {
    window.location.hash = '#/login';
  }
}

// Revokes the session on the server (every copy of the cookie), then locally.
// No parameters: pages pass it straight to addEventListener, which hands it the click event.
export async function logout() {
  try {
    await fetch('/auth/logout', { method: 'POST' });
  } catch {
    // Even if the server can't be reached, the user is logged out here.
  }
  endSession();
}
