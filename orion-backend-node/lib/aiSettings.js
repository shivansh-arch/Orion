// Each user's own AI provider, model and API key. The key is encrypted with
// AI_KEY_SECRET (AES-256-GCM, lib/tokenCrypto.js), decrypted only in memory to
// forward one request to the Python core, and never sent back to the browser.
const AiSettings = require("../model/AiSettings");
const { decryptToken, encryptToken } = require("./tokenCrypto");

const AI_PROVIDERS = ["groq", "openai", "openrouter"];

const MODEL_ID = /^\S{1,200}$/;
const API_KEY = /^\S{8,500}$/;

const trimmed = (value) => (typeof value === "string" ? value.trim() : "");

// The message to show, or null when the settings look usable.
function validateAiSettings({ provider, model, apiKey } = {}) {
    if (!AI_PROVIDERS.includes(trimmed(provider))) {
        return "Pick Groq, OpenAI or OpenRouter.";
    }
    if (!MODEL_ID.test(trimmed(model))) {
        return "Enter a model ID (no spaces).";
    }
    if (!API_KEY.test(trimmed(apiKey))) {
        return "Paste your API key (no spaces).";
    }
    return null;
}

const describeDoc = (doc) => ({ configured: true, provider: doc.provider, model: doc.model, keyLast4: doc.keyLast4 });

function createAiStore({ secret }) {
    return {
        // { provider, model, apiKey } for one request, or null when the user has
        // no usable settings (none saved, or the key can't be decrypted any more).
        async load(userId) {
            const doc = await AiSettings.findOne({ userId }).lean();
            if (!doc) {
                return null;
            }
            try {
                return { provider: doc.provider, model: doc.model, apiKey: decryptToken(doc.keyCipher, secret) };
            } catch {
                console.error(`ai settings unreadable user=${userId}`);
                return null;
            }
        },

        async save(userId, { provider, model, apiKey }) {
            const key = trimmed(apiKey);
            const doc = await AiSettings.findOneAndUpdate(
                { userId },
                {
                    provider: trimmed(provider),
                    model: trimmed(model),
                    keyCipher: encryptToken(key, secret),
                    keyLast4: key.slice(-4),
                },
                { upsert: true, returnDocument: "after", runValidators: true },
            ).lean();
            return describeDoc(doc);
        },

        async remove(userId) {
            await AiSettings.deleteOne({ userId });
        },

        async describe(userId) {
            const doc = await AiSettings.findOne({ userId }).lean();
            return doc ? describeDoc(doc) : { configured: false };
        },
    };
}

module.exports = { AI_PROVIDERS, createAiStore, validateAiSettings };
