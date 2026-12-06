const express = require("express");

const defaultAuth = require("../middleware/auth");
const { requireAi } = require("../lib/aiSwitch");

const MAX_TEXT_LENGTH = 2000;
// Live mentor calls took up to ~40 s when Groq rate-limits.
const CORE_TIMEOUT_MS = 90000;
const SESSION_ID = /^[0-9a-f]{32}$/;
// Errors the core words for the user (424: the user's AI provider failed);
// anything else is hidden behind a 502.
const PASS_THROUGH = new Set([200, 404, 409, 424, 503]);

const passThrough = (req, res, next) => next();

function createMentorRouter({ coreUrl, internalKey, aiStore, fetchImpl = fetch, limiter = passThrough, timeoutMs = CORE_TIMEOUT_MS, auth = defaultAuth }) {
    const router = express.Router();

    // Never logs the text: only who, which step and what went wrong.
    async function forward(req, res, step, path, body) {
        try {
            const response = await fetchImpl(`${coreUrl}${path}`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Orion-Internal-Key": internalKey },
                // The user's own provider, model and key, for this one step.
                body: JSON.stringify({ ...body, llm: req.aiCredentials }),
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (PASS_THROUGH.has(response.status)) {
                return res.status(response.status).json(await response.json());
            }
            console.error(`mentor ${step} failed user=${req.user.id} core_status=${response.status}`);
            res.status(502).json({ error: "The mentor is unavailable. Please try again." });
        } catch (err) {
            console.error(`mentor ${step} failed user=${req.user.id} reason=${err.name}`);
            if (err.name === "TimeoutError") {
                return res.status(504).json({ error: "The mentor took too long. Please try again." });
            }
            res.status(502).json({ error: "The mentor is unavailable. Please try again." });
        }
    }

    function sessionStep(step) {
        return (req, res) => {
            if (!SESSION_ID.test(req.params.id)) {
                return res.status(404).json({ error: "Session not found." });
            }
            const text = req.body && req.body.text;
            if (typeof text !== "string" || !text.trim()) {
                return res.status(400).json({ error: "Please write an answer." });
            }
            if (text.length > MAX_TEXT_LENGTH) {
                return res.status(413).json({ error: `Answers can be at most ${MAX_TEXT_LENGTH} characters.` });
            }
            // The user id always comes from the JWT, never from the request body.
            return forward(req, res, step, `/mentor/sessions/${req.params.id}/${step}`, { userId: req.user.id.toString(), text });
        };
    }

    const aiOn = requireAi(coreUrl, aiStore);

    router.post("/sessions", auth, aiOn, limiter, (req, res) =>
        forward(req, res, "start", "/mentor/sessions", { userId: req.user.id.toString() }));
    router.post("/sessions/:id/answer", auth, aiOn, limiter, sessionStep("answer"));
    router.post("/sessions/:id/revise", auth, aiOn, limiter, sessionStep("revise"));

    return router;
}

module.exports = { createMentorRouter };
