// Settings → AI model: each user's own provider, model and API key.
// A key is saved only after the Python core has tested it with one tiny real
// call (POST /llm/check). The key is never logged and never sent back.
const express = require("express");

const defaultAuth = require("../middleware/auth");
const { AI_OFF_MESSAGE, CORE_WAKE_TIMEOUT_MS, WAKING_MESSAGE } = require("../lib/aiSwitch");
const { validateAiSettings } = require("../lib/aiSettings");

// Two tiny calls; a slow provider or a cold-starting core needs some room.
const CHECK_TIMEOUT_MS = CORE_WAKE_TIMEOUT_MS;
const CHECK_FAILED = "Orion couldn't test your key right now. Please try again.";

const passThrough = (req, res, next) => next();

function createAiSettingsRouter({ coreUrl, internalKey, store, fetchImpl = fetch, limiter = passThrough, auth = defaultAuth, timeoutMs = CHECK_TIMEOUT_MS }) {
    const router = express.Router();

    router.get("/", auth, async (req, res) => {
        res.json(await store.describe(req.user.id));
    });

    router.put("/", auth, limiter, async (req, res) => {
        if (!coreUrl) {
            return res.status(503).json({ error: AI_OFF_MESSAGE, code: "ai_off" });
        }
        const body = req.body || {};
        const invalid = validateAiSettings(body);
        if (invalid) {
            return res.status(400).json({ error: invalid });
        }
        const llm = { provider: body.provider.trim(), model: body.model.trim(), apiKey: body.apiKey.trim() };

        let response;
        try {
            response = await fetchImpl(`${coreUrl}/llm/check`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Orion-Internal-Key": internalKey },
                body: JSON.stringify({ llm }),
                signal: AbortSignal.timeout(timeoutMs),
            });
        } catch (err) {
            console.error(`ai settings check failed user=${req.user.id} reason=${err.name}`);
            if (err.name === "TimeoutError") {
                return res.status(504).json({ error: WAKING_MESSAGE, code: "ai_waking" });
            }
            return res.status(502).json({ error: CHECK_FAILED });
        }

        if (response.status === 424) {
            // The core words provider failures for the user: bad key, unknown model, ...
            return res.status(424).json(await response.json());
        }
        if (response.status !== 200) {
            console.error(`ai settings check failed user=${req.user.id} core_status=${response.status}`);
            return res.status(502).json({ error: CHECK_FAILED });
        }

        res.json(await store.save(req.user.id, llm));
    });

    router.delete("/", auth, async (req, res) => {
        await store.remove(req.user.id);
        res.json({ configured: false });
    });

    return router;
}

module.exports = { createAiSettingsRouter };
