// Orion's AI runs in the Python core. When ORION_BACKEND_URL is not set (the
// deployed site until users can bring their own API key), every route that
// would call the core answers with this notice instead, before doing any work.
const AI_OFF_MESSAGE = "Orion's AI isn't switched on yet. Soon you'll add your own API key in Settings to start chatting.";

function requireAi(coreUrl) {
    return (req, res, next) => {
        if (!coreUrl) {
            return res.status(503).json({ error: AI_OFF_MESSAGE, code: "ai_off" });
        }
        next();
    };
}

module.exports = { AI_OFF_MESSAGE, requireAi };
