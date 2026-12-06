const crypto = require("node:crypto");
const express = require("express");
const mongoose = require("mongoose");

const defaultAuth = require("../middleware/auth");
const { CORE_WAKE_TIMEOUT_MS, WAKING_MESSAGE, requireAi } = require("../lib/aiSwitch");
const GithubConnection = require("../model/GithubConnection");
const OAuthState = require("../model/OAuthState");
const { buildAuthorizeUrl, exchangeCode, fetchGithubUser } = require("../lib/githubOAuth");
const { decryptToken, encryptToken } = require("../lib/tokenCrypto");

const STATE_TTL_MS = 10 * 60 * 1000;
const CORE_TIMEOUT_MS = CORE_WAKE_TIMEOUT_MS;
const SUCCESS_REDIRECT = "/#/profile";
const ERROR_REDIRECT = "/#/settings?github=error";
// The one failure the user can fix themselves, so Settings explains it.
const ALREADY_LINKED_REDIRECT = "/#/settings?github=already_linked";

class AlreadyLinked extends Error {}

// Written by the Python API, keyed by the user id as a string.
const PYTHON_COLLECTIONS = ["github_syncs", "github_repos", "github_commits", "developer_profiles", "mentor_sessions"];

async function purgeSyncedData(userId) {
    const db = mongoose.connection.db;
    await Promise.all(
        PYTHON_COLLECTIONS.map((name) => db.collection(name).deleteMany({ userId: userId.toString() })),
    );
}

const passThrough = (req, res, next) => next();

function createGithubRouter({ config, fetchImpl = fetch, coreUrl, internalKey, aiStore, syncLimiter = passThrough, auth = defaultAuth }) {
    const router = express.Router();

    router.use((req, res, next) => {
        if (!config) {
            return res.status(503).json({ error: "GitHub is not configured." });
        }
        next();
    });

    router.post("/connect", auth, async (req, res) => {
        try {
            const state = crypto.randomBytes(32).toString("base64url");
            await OAuthState.create({
                state,
                userId: req.user.id,
                expiresAt: new Date(Date.now() + STATE_TTL_MS),
            });
            res.json({ url: buildAuthorizeUrl({ clientId: config.clientId, redirectUri: config.redirectUri, state }) });
        } catch (err) {
            console.error(`github connect failed user=${req.user.id} reason=${err.message}`);
            res.status(500).json({ error: "Internal server error." });
        }
    });

    // A plain browser redirect from GitHub: there is no JWT here, so the
    // single-use `state` is the only thing that ties it to an Orion user.
    router.get("/callback", async (req, res) => {
        const { code, state } = req.query;
        let userId = "unknown";

        try {
            if (typeof code !== "string" || typeof state !== "string" || !code || !state) {
                throw new Error("missing code or state");
            }

            const saved = await OAuthState.findOneAndDelete({ state, purpose: "connect" });
            if (!saved || saved.expiresAt < new Date()) {
                throw new Error("unknown or expired state");
            }
            userId = saved.userId;

            const token = await exchangeCode({
                code,
                clientId: config.clientId,
                clientSecret: config.clientSecret,
                redirectUri: config.redirectUri,
                fetchImpl,
            });
            const githubUser = await fetchGithubUser({ token, fetchImpl });

            const owner = await GithubConnection.findOne({ githubId: githubUser.id });
            if (owner && owner.userId.toString() !== userId.toString()) {
                throw new AlreadyLinked("GitHub account already linked to another user");
            }

            const previous = await GithubConnection.findOne({ userId });
            if (previous && previous.githubId !== githubUser.id) {
                await purgeSyncedData(userId);
            }

            await GithubConnection.findOneAndUpdate(
                { userId },
                {
                    githubId: githubUser.id,
                    login: githubUser.login,
                    tokenEncrypted: encryptToken(token, config.tokenKey),
                    connectedAt: new Date(),
                },
                { upsert: true },
            );

            res.redirect(SUCCESS_REDIRECT);
        } catch (err) {
            console.error(`github callback failed user=${userId} reason=${err.message}`);
            res.redirect(err instanceof AlreadyLinked ? ALREADY_LINKED_REDIRECT : ERROR_REDIRECT);
        }
    });

    router.get("/status", auth, async (req, res) => {
        try {
            const conn = await GithubConnection.findOne({ userId: req.user.id }).lean();
            if (!conn) {
                return res.json({ connected: false });
            }
            const db = mongoose.connection.db;
            const mine = { userId: req.user.id.toString() };
            const [sync, profile] = await Promise.all([
                db.collection("github_syncs").findOne(mine, { projection: { _id: 0 } }),
                db.collection("developer_profiles").findOne(mine, { projection: { _id: 0 } }),
            ]);
            res.json({ connected: true, login: conn.login, sync, profile });
        } catch (err) {
            console.error(`github status failed user=${req.user.id} reason=${err.message}`);
            res.status(500).json({ error: "Internal server error." });
        }
    });

    // Hands the decrypted token to the Python core for this one sync; it never stores it.
    router.post("/sync", auth, requireAi(coreUrl, aiStore), syncLimiter, async (req, res) => {
        try {
            const conn = await GithubConnection.findOne({ userId: req.user.id }).lean();
            if (!conn) {
                return res.status(400).json({ error: "Connect GitHub first." });
            }

            const response = await fetchImpl(`${coreUrl}/mentor/sync`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Orion-Internal-Key": internalKey },
                body: JSON.stringify({
                    userId: req.user.id.toString(),
                    githubToken: decryptToken(conn.tokenEncrypted, config.tokenKey),
                    githubLogin: conn.login,
                    // The profile build runs on the user's own AI key.
                    llm: req.aiCredentials,
                }),
                signal: AbortSignal.timeout(CORE_TIMEOUT_MS),
            });

            if (response.status === 202 || response.status === 409) {
                return res.status(response.status).json(await response.json());
            }
            console.error(`github sync start failed user=${req.user.id} core_status=${response.status}`);
            res.status(502).json({ error: "Could not start the sync. Please try again." });
        } catch (err) {
            console.error(`github sync start failed user=${req.user.id} reason=${err.name}`);
            if (err.name === "TimeoutError") {
                return res.status(504).json({ error: WAKING_MESSAGE, code: "ai_waking" });
            }
            res.status(502).json({ error: "Could not start the sync. Please try again." });
        }
    });

    router.delete("/connection", auth, async (req, res) => {
        try {
            await GithubConnection.deleteOne({ userId: req.user.id });
            await purgeSyncedData(req.user.id);
            res.json({ ok: true });
        } catch (err) {
            console.error(`github disconnect failed user=${req.user.id} reason=${err.message}`);
            res.status(500).json({ error: "Internal server error." });
        }
    });

    return router;
}

module.exports = { createGithubRouter, PYTHON_COLLECTIONS };
