// "Continue with Google / GitHub". Mounted at /auth before routes/auto.js.
//
// The flow: /start saves a single-use `state` (plus the PKCE verifier) in
// MongoDB and in a short-lived cookie, then sends the browser to the provider.
// The provider sends it back to /callback, where the state must match both,
// so nobody can finish a sign-in that this browser didn't start (login CSRF).
//
// Policy A: an email that already belongs to an Orion account is refused,
// never auto-linked, because Orion's own signup doesn't verify emails.
const crypto = require("node:crypto");
const express = require("express");

const defaultAuth = require("../middleware/auth");
const LoginIdentity = require("../model/LoginIdentity");
const OAuthState = require("../model/OAuthState");
const User = require("../model/User");
const { setSessionCookie, signSession } = require("../lib/session");
const {
    buildAuthorizeUrl,
    exchangeCode,
    fetchIdentity,
    pkcePair,
    UnverifiedEmail,
} = require("../lib/signInProviders");

const OAUTH_COOKIE = "orion_oauth";
const STATE_TTL_MS = 10 * 60 * 1000;
const DUPLICATE_KEY = 11000;

// Lax, not Strict: the provider sends the browser back with a cross-site
// top-level GET, and a Strict cookie would not come with it.
function oauthCookieOptions(env = process.env) {
    return { httpOnly: true, sameSite: "lax", path: "/auth", maxAge: STATE_TTL_MS, secure: env.NODE_ENV === "production" };
}

// A failure with a reason the page explains (see Settings and the login page).
class SignInRefused extends Error {
    constructor(reason) {
        super(reason);
        this.name = "SignInRefused";
        this.reason = reason;
    }
}

const passThrough = (req, res, next) => next();

const PROVIDER_NAMES = ["google", "github"];
const sameId = (a, b) => a.toString() === b.toString();

// Link while logged in: the only way a provider joins an existing account.
async function linkIdentity(userId, provider, identity) {
    const user = await User.findById(userId);
    if (!user) throw new SignInRefused("error");

    const owner = await LoginIdentity.findOne({ provider, subject: identity.subject });
    if (owner && !sameId(owner.userId, user._id)) throw new SignInRefused("already_linked");
    if (owner) return;

    // One identity per provider per user: a different Google account replaces the old one.
    await LoginIdentity.deleteOne({ userId: user._id, provider });
    try {
        await LoginIdentity.create({ provider, subject: identity.subject, userId: user._id, email: identity.email });
    } catch (err) {
        if (err.code === DUPLICATE_KEY) throw new SignInRefused("already_linked");
        throw err;
    }
}

async function findOrCreateUser(provider, identity) {
    const linked = await LoginIdentity.findOne({ provider, subject: identity.subject });
    if (linked) {
        const user = await User.findById(linked.userId);
        if (!user) throw new SignInRefused("error");
        return user;
    }

    if (await User.exists({ email: identity.email })) {
        throw new SignInRefused("email_taken");
    }

    let user;
    try {
        user = await User.create({ email: identity.email });
    } catch (err) {
        // Someone else created this email between our check and the insert.
        if (err.code === DUPLICATE_KEY) throw new SignInRefused("email_taken");
        throw err;
    }
    try {
        await LoginIdentity.create({ provider, subject: identity.subject, userId: user._id, email: identity.email });
    } catch (err) {
        await User.deleteOne({ _id: user._id });
        throw err;
    }
    return user;
}

function createSignInRouter({ config, fetchImpl = fetch, auth = defaultAuth, startLimiter = passThrough }) {
    const router = express.Router();

    router.get("/providers", (req, res) => {
        res.json({ providers: Object.keys(config.providers) });
    });

    function knownProvider(req, res, next) {
        if (!Object.hasOwn(config.providers, req.params.provider)) {
            return res.status(404).json({ error: "Unknown sign-in provider." });
        }
        next();
    }

    // Saves the state, sets the cookie, and returns the provider's consent URL.
    async function beginFlow(res, provider, purpose, userId) {
        const state = crypto.randomBytes(32).toString("base64url");
        const { verifier, challenge } = pkcePair();
        await OAuthState.create({
            state,
            purpose,
            provider,
            codeVerifier: verifier,
            userId,
            expiresAt: new Date(Date.now() + STATE_TTL_MS),
        });
        res.cookie(OAUTH_COOKIE, state, oauthCookieOptions());
        return buildAuthorizeUrl(config, provider, { state, challenge });
    }

    router.post("/:provider/link", auth, startLimiter, knownProvider, async (req, res) => {
        try {
            res.json({ url: await beginFlow(res, req.params.provider, "link", req.user.id) });
        } catch (err) {
            console.error(`signin link failed provider=${req.params.provider} user=${req.user.id} reason=${err.name}`);
            res.status(500).json({ error: "Internal server error." });
        }
    });

    router.delete("/identities/:provider", auth, async (req, res) => {
        const { provider } = req.params;
        try {
            if (!PROVIDER_NAMES.includes(provider)) {
                return res.status(404).json({ error: "That sign-in method is not linked." });
            }
            const [identity, user, others] = await Promise.all([
                LoginIdentity.findOne({ userId: req.user.id, provider }),
                User.findById(req.user.id).select("password").lean(),
                LoginIdentity.countDocuments({ userId: req.user.id, provider: { $ne: provider } }),
            ]);
            if (!identity) {
                return res.status(404).json({ error: "That sign-in method is not linked." });
            }
            if (!(user && user.password) && others === 0) {
                return res.status(409).json({ error: "Add another sign-in method before removing this one." });
            }
            await LoginIdentity.deleteOne({ _id: identity._id });
            res.json({ ok: true });
        } catch (err) {
            console.error(`signin unlink failed provider=${provider} user=${req.user.id} reason=${err.name}`);
            res.status(500).json({ error: "Internal server error." });
        }
    });

    router.get("/:provider/start", startLimiter, knownProvider, async (req, res) => {
        try {
            res.redirect(await beginFlow(res, req.params.provider, "login"));
        } catch (err) {
            console.error(`signin start failed provider=${req.params.provider} reason=${err.name}`);
            res.redirect("/#/login?signin=error");
        }
    });

    router.get("/:provider/callback", startLimiter, knownProvider, async (req, res) => {
        const { provider } = req.params;
        const { code, state, error } = req.query;
        const cookieState = req.cookies?.[OAUTH_COOKIE];
        const { maxAge, ...clearOptions } = oauthCookieOptions();
        res.clearCookie(OAUTH_COOKIE, clearOptions);

        let purpose = "login";
        try {
            // The state is checked before anything else, `error` included, so a
            // forged callback learns nothing and a cancel lands on the right page.
            if (typeof state !== "string" || !state || cookieState !== state) {
                throw new SignInRefused("error");
            }
            const saved = await OAuthState.findOneAndDelete({ state, provider, purpose: { $in: ["login", "link"] } });
            if (!saved || saved.expiresAt < new Date()) {
                throw new SignInRefused("error");
            }
            purpose = saved.purpose;

            if (error) throw new SignInRefused("cancelled");
            if (typeof code !== "string" || !code) throw new SignInRefused("error");

            const token = await exchangeCode(config, provider, { code, verifier: saved.codeVerifier, fetchImpl });
            const identity = await fetchIdentity(provider, token, { fetchImpl });

            if (purpose === "link") {
                await linkIdentity(saved.userId, provider, identity);
                return res.redirect("/#/settings?signin=linked");
            }

            const user = await findOrCreateUser(provider, identity);
            setSessionCookie(res, signSession(user, process.env.JWT_SECRET));
            res.redirect("/#/chat");
        } catch (err) {
            let reason = "error";
            if (err instanceof SignInRefused) reason = err.reason;
            else if (err instanceof UnverifiedEmail) reason = "unverified_email";
            // Never the code, token, verifier or email.
            console.error(`signin callback failed provider=${provider} purpose=${purpose} reason=${err.name}:${reason}`);
            res.redirect(`${purpose === "link" ? "/#/settings" : "/#/login"}?signin=${reason}`);
        }
    });

    return router;
}

module.exports = { createSignInRouter, OAUTH_COOKIE };
