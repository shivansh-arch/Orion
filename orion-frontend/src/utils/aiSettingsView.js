import { escapeHtml } from './html.js';

// The AI providers a user can bring their own key for (same list as the
// server). Suggestions are only models Orion has been checked with.
export const AI_PROVIDERS = [
  { id: 'groq', label: 'Groq', keyUrl: 'https://console.groq.com/keys', suggestions: ['openai/gpt-oss-20b'] },
  { id: 'openai', label: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', suggestions: [] },
  { id: 'openrouter', label: 'OpenRouter', keyUrl: 'https://openrouter.ai/keys', suggestions: [] },
];

export function providerInfo(id) {
  return AI_PROVIDERS.find((p) => p.id === id);
}

const trimmed = (value) => (typeof value === 'string' ? value.trim() : '');

// Same rules and wording as the server (orion-backend-node/lib/aiSettings.js),
// so most mistakes are caught before a key is sent anywhere.
export function aiFormError({ provider, model, apiKey } = {}) {
  if (!providerInfo(trimmed(provider))) return 'Pick Groq, OpenAI or OpenRouter.';
  if (!/^\S{1,200}$/.test(trimmed(model))) return 'Enter a model ID (no spaces).';
  if (!/^\S{8,500}$/.test(trimmed(apiKey))) return 'Paste your API key (no spaces).';
  return null;
}

// Escaped text for the status line: the key itself is never sent to the browser.
export function savedAiLabel(settings) {
  if (!settings || !settings.configured) return 'No AI model saved yet.';
  const label = providerInfo(settings.provider)?.label || settings.provider;
  return escapeHtml(`Saved: ${label} · ${settings.model} · key ends in ${settings.keyLast4}`);
}
