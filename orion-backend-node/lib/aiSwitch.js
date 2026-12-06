// AI runs on each user's own provider and key (lib/aiSettings.js).
// No Python core configured: AI is off for everyone ("ai_off").
// No saved settings for this user: they are pointed to Settings ("no_ai_key").
const AI_OFF_MESSAGE = "Orion's AI is switched off on this server.";
const NO_KEY_MESSAGE = "Add your AI provider and API key in Settings → AI model to start chatting.";
// The free Render plan puts the Python core to sleep after 15 idle minutes; the
// first request after that waits for it to start (about 30-60 s). Calls to the
// core allow at least this long, and say so plainly when even that runs out.
const CORE_WAKE_TIMEOUT_MS = 90000;
const WAKING_MESSAGE = "Orion's AI is waking up after a rest. Please try again in a minute.";

// After auth: sets req.aiCredentials = { provider, model, apiKey } for the route.
function requireAi(coreUrl, store) {
    return async (req, res, next) => {
        if (!coreUrl) {
            return res.status(503).json({ error: AI_OFF_MESSAGE, code: "ai_off" });
        }
        let credentials;
        try {
            credentials = await store.load(req.user.id);
        } catch (err) {
            console.error(`ai settings load failed user=${req.user.id} reason=${err.name}`);
            return res.status(500).json({ error: "Internal server error." });
        }
        if (!credentials) {
            return res.status(409).json({ error: NO_KEY_MESSAGE, code: "no_ai_key" });
        }
        req.aiCredentials = credentials;
        next();
    };
}

module.exports = { AI_OFF_MESSAGE, CORE_WAKE_TIMEOUT_MS, NO_KEY_MESSAGE, WAKING_MESSAGE, requireAi };
