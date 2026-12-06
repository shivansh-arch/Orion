import { endSession } from './auth.js';

// The browser sends the session cookie by itself (same origin). A 401 means the
// session is gone, so the page drops it and shows the login screen, except
// where the caller handles 401 itself (on401: null), like a wrong password.
async function request(url, options = {}, { on401 = endSession } = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const response = await fetch(url, { ...options, headers });
  if (response.status === 401 && on401) {
    on401();
    throw new Error('Session expired. Please log in again.');
  }
  return response;
}

export async function signup(email, password) {
  const res = await request('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  }, { on401: null });
  return res.json();
}

export async function login(email, password) {
  const res = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  }, { on401: null });
  return res.json();
}

export async function sendMessage(message, conversationId) {
  const body = { message };
  if (conversationId) body.conversationId = conversationId;
  const res = await request('/chat', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return res.json();
}

export async function getConversations() {
  const res = await request('/conversations');
  return res.json();
}

export async function getMessages(conversationId) {
  const res = await request(`/conversations/${conversationId}/messages`);
  return res.json();
}

export async function deleteConversation(conversationId) {
  const res = await request(`/conversations/${conversationId}`, {
    method: 'DELETE',
  });
  return res.json();
}

// GitHub and mentor calls report failures in the page, so they return the
// status and body instead of throwing on 4xx/5xx.
async function call(url, options = {}) {
  let res;
  try {
    res = await request(url, options);
  } catch (err) {
    return { ok: false, status: 0, data: { error: err.message || 'Could not reach Orion. Check your connection.' } };
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    // Proxies answer some failures with HTML; the status still tells the story.
  }
  return { ok: res.ok, status: res.status, data };
}

const SESSION_ID = /^[0-9a-f]{32}$/;

function sessionPath(id, step) {
  if (!SESSION_ID.test(id)) throw new Error('Invalid session id.');
  return `/mentor/sessions/${id}/${step}`;
}

export function githubConnect() {
  return call('/github/connect', { method: 'POST' });
}

export function githubStatus() {
  return call('/github/status');
}

export function githubSync() {
  return call('/github/sync', { method: 'POST' });
}

export function githubDisconnect() {
  return call('/github/connection', { method: 'DELETE' });
}

export function mentorStart() {
  return call('/mentor/sessions', { method: 'POST' });
}

export function mentorAnswer(id, text) {
  return call(sessionPath(id, 'answer'), { method: 'POST', body: JSON.stringify({ text }) });
}

export function mentorRevise(id, text) {
  return call(sessionPath(id, 'revise'), { method: 'POST', body: JSON.stringify({ text }) });
}

// ---------- Google / GitHub sign-in ----------

// Which providers the server has set up. Works logged out, so a failure just means "none".
export async function signInProviders() {
  try {
    const res = await request('/auth/providers', {}, { on401: null });
    if (!res.ok) return [];
    const { providers } = await res.json();
    return Array.isArray(providers) ? providers : [];
  } catch {
    return [];
  }
}

export function currentAccount() {
  return call('/auth/me');
}

export function linkProvider(provider) {
  return call(`/auth/${encodeURIComponent(provider)}/link`, { method: 'POST' });
}

export function unlinkProvider(provider) {
  return call(`/auth/identities/${encodeURIComponent(provider)}`, { method: 'DELETE' });
}

// ---------- AI model (the user's own provider, model and key) ----------

export function getAiSettings() {
  return call('/settings/ai');
}

// The server tests the key before saving it; failures come back in data.error.
export function saveAiSettings(provider, model, apiKey) {
  return call('/settings/ai', { method: 'PUT', body: JSON.stringify({ provider, model, apiKey }) });
}

export function removeAiSettings() {
  return call('/settings/ai', { method: 'DELETE' });
}
