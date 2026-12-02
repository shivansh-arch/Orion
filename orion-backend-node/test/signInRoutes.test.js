const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");

process.env.JWT_SECRET = "test-secret";

const authRoutes = require("../routes/auto");
const { createSignInRouter, OAUTH_COOKIE } = require("../routes/signIn");
const { signInConfig } = require("../lib/signInProviders");
const User = require("../model/User");
const LoginIdentity = require("../model/LoginIdentity");
const OAuthState = require("../model/OAuthState");
const { SESSION_COOKIE } = require("../lib/session");

// Its own database: node --test runs files in parallel.
const TEST_DB = process.env.MONGO_TEST_SIGNIN_URI || "mongodb://127.0.0.1:27017/orion_test_signin";

const BOTH = signInConfig({
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-secret",
    GITHUB_LOGIN_CLIENT_ID: "gh-id",
    GITHUB_LOGIN_CLIENT_SECRET: "gh-secret",
});

// Fake providers: each code logs in as the identity in these tables.
const googleUsers = {};
const githubUsers = {};

async function fakeProviders(url, options = {}) {
    const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
    if (url === "https://oauth2.googleapis.com/token") {
        const code = new URLSearchParams(options.body).get("code");
        if (code === "boom") throw new Error("network down");
        return reply(googleUsers[code] ? { access_token: `tok-${code}` } : { error: "invalid_grant" });
    }
    if (url === "https://github.com/login/oauth/access_token") {
        const { code } = JSON.parse(options.body);
        return reply(githubUsers[code] ? { access_token: `tok-${code}` } : { error: "bad_verification_code" });
    }
    const code = options.headers.Authorization.replace("Bearer tok-", "");
    if (url === "https://openidconnect.googleapis.com/v1/userinfo") return reply(googleUsers[code]);
    if (url === "https://api.github.com/user") return reply({ id: githubUsers[code].id });
    if (url === "https://api.github.com/user/emails") return reply(githubUsers[code].emails);
    throw new Error(`unexpected URL ${url}`);
}

function startApp(config) {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/auth", createSignInRouter({ config, fetchImpl: fakeProviders }));
    app.use("/auth", authRoutes);
    return new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
}

let server;
let base;

test.before(async () => {
    await mongoose.connect(TEST_DB);
    server = await startApp(BOTH);
    base = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await Promise.all([User.init(), LoginIdentity.init(), OAuthState.init()]);
    for (const table of [googleUsers, githubUsers]) {
        for (const key of Object.keys(table)) delete table[key];
    }
});

test.after(async () => {
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

function get(path, { cookie, baseUrl = base } = {}) {
    return fetch(`${baseUrl}${path}`, { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" });
}

function cookieLine(res, name) {
    return res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) || null;
}

function cookiePair(res, name) {
    const line = cookieLine(res, name);
    return line ? line.split(";")[0] : null;
}

async function start(provider) {
    const res = await get(`/auth/${provider}/start`);
    assert.equal(res.status, 302);
    const state = new URL(res.headers.get("location")).searchParams.get("state");
    return { res, state, cookie: cookiePair(res, OAUTH_COOKIE) };
}

async function signIn(provider, code) {
    const { state, cookie } = await start(provider);
    const res = await get(`/auth/${provider}/callback?code=${code}&state=${state}`, { cookie });
    return { res, state };
}

test("GET /providers lists only configured providers", async () => {
    const googleOnly = await startApp(signInConfig({ GOOGLE_CLIENT_ID: "g-id", GOOGLE_CLIENT_SECRET: "g-secret" }));
    try {
        const other = `http://127.0.0.1:${googleOnly.address().port}`;
        const res = await get("/auth/providers", { baseUrl: other });
        assert.deepEqual(await res.json(), { providers: ["google"] });
        assert.equal((await get("/auth/github/start", { baseUrl: other })).status, 404);
    } finally {
        googleOnly.close();
    }
});

test("GET /:provider/start redirects to the provider with a bound state", async () => {
    const { res, state } = await start("google");
    const location = new URL(res.headers.get("location"));
    assert.equal(location.host, "accounts.google.com");
    assert.ok(state.length >= 40);

    const line = cookieLine(res, OAUTH_COOKIE);
    assert.ok(line, "the oauth cookie is set");
    for (const flag of ["HttpOnly", "SameSite=Lax", "Path=/auth", "Max-Age=600"]) {
        assert.ok(line.includes(flag), `${flag} in ${line}`);
    }
    assert.equal(line.split(";")[0], `${OAUTH_COOKIE}=${state}`);

    const saved = await OAuthState.findOne({ state });
    assert.equal(saved.purpose, "login");
    assert.equal(saved.provider, "google");
    assert.ok(saved.codeVerifier);
    assert.equal(saved.userId, undefined);
});

test("an unknown provider is 404", async () => {
    assert.equal((await get("/auth/facebook/start")).status, 404);
});

test("a first Google sign-in creates a passwordless user and logs in", async () => {
    googleUsers.c1 = { sub: "g-1", email: "new@orion.local", email_verified: true };
    const { res, state } = await signIn("google", "c1");

    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/#/chat");
    const oauthLine = cookieLine(res, OAUTH_COOKIE);
    assert.ok(oauthLine && /Expires=Thu, 01 Jan 1970/.test(oauthLine), "the oauth cookie is cleared");
    assert.equal(await OAuthState.countDocuments({ state }), 0);

    const session = cookiePair(res, SESSION_COOKIE);
    assert.ok(session);
    const me = await (await get("/auth/me", { cookie: session })).json();
    assert.equal(me.email, "new@orion.local");
    assert.equal(me.hasPassword, false);
    assert.deepEqual(me.identities, ["google"]);

    const user = await User.findOne({ email: "new@orion.local" });
    assert.equal(user.password, undefined);
    assert.equal(await LoginIdentity.countDocuments({ provider: "google", subject: "g-1", userId: user._id }), 1);
});

test("a returning identity opens the same account, even after an email change", async () => {
    googleUsers.c1 = { sub: "g-1", email: "new@orion.local", email_verified: true };
    await signIn("google", "c1");
    googleUsers.c2 = { sub: "g-1", email: "renamed@orion.local", email_verified: true };
    const { res } = await signIn("google", "c2");

    assert.equal(res.headers.get("location"), "/#/chat");
    const me = await (await get("/auth/me", { cookie: cookiePair(res, SESSION_COOKIE) })).json();
    assert.equal(me.email, "new@orion.local");
    assert.equal(await User.countDocuments(), 1);
});

test("GitHub sign-in uses the primary verified email", async () => {
    githubUsers.h1 = { id: 42, emails: [{ email: "Octo@Orion.local", primary: true, verified: true }] };
    const { res } = await signIn("github", "h1");
    assert.equal(res.headers.get("location"), "/#/chat");
    const identity = await LoginIdentity.findOne({ provider: "github" });
    assert.equal(identity.subject, "42");
    assert.equal(identity.email, "octo@orion.local");
});

test("an email that already has an Orion account is refused, whatever its case", async () => {
    const existing = await User.create({ email: "alice@orion.local", password: "hash" });
    googleUsers.c1 = { sub: "g-9", email: "Alice@Orion.local", email_verified: true };
    const { res } = await signIn("google", "c1");

    assert.equal(res.headers.get("location"), "/#/login?signin=email_taken");
    assert.equal(cookieLine(res, SESSION_COOKIE), null);
    assert.equal(await LoginIdentity.countDocuments(), 0);
    const after = await User.findById(existing._id);
    assert.equal(after.password, "hash");
    assert.equal(await User.countDocuments(), 1);
});

test("an unverified provider email is refused", async () => {
    googleUsers.c1 = { sub: "g-1", email: "new@orion.local", email_verified: false };
    const { res } = await signIn("google", "c1");
    assert.equal(res.headers.get("location"), "/#/login?signin=unverified_email");
    assert.equal(await User.countDocuments(), 0);
});

test("cancelling on the consent screen says so", async () => {
    const { state, cookie } = await start("google");
    const res = await get(`/auth/google/callback?error=access_denied&state=${state}`, { cookie });
    assert.equal(res.headers.get("location"), "/#/login?signin=cancelled");
});

test("bad state, cookie or provider replies are refused without a session", async () => {
    googleUsers.c1 = { sub: "g-1", email: "new@orion.local", email_verified: true };

    const cases = {
        "no cookie": async () => {
            const { state } = await start("google");
            return get(`/auth/google/callback?code=c1&state=${state}`);
        },
        "cookie from another flow": async () => {
            const { state } = await start("google");
            const other = await start("google");
            return get(`/auth/google/callback?code=c1&state=${state}`, { cookie: other.cookie });
        },
        "unknown state": async () => get("/auth/google/callback?code=c1&state=nope", { cookie: `${OAUTH_COOKIE}=nope` }),
        "expired state": async () => {
            const { state, cookie } = await start("google");
            await OAuthState.updateOne({ state }, { expiresAt: new Date(Date.now() - 1000) });
            return get(`/auth/google/callback?code=c1&state=${state}`, { cookie });
        },
        "reused state": async () => {
            const { state, cookie } = await start("google");
            await get(`/auth/google/callback?code=c1&state=${state}`, { cookie });
            return get(`/auth/google/callback?code=c1&state=${state}`, { cookie });
        },
        "state from another provider": async () => {
            const { state, cookie } = await start("google");
            return get(`/auth/github/callback?code=c1&state=${state}`, { cookie });
        },
        "provider down": async () => {
            const { state, cookie } = await start("google");
            return get(`/auth/google/callback?code=boom&state=${state}`, { cookie });
        },
    };

    for (const [name, run] of Object.entries(cases)) {
        const res = await run();
        assert.equal(res.headers.get("location"), "/#/login?signin=error", name);
        assert.equal(cookieLine(res, SESSION_COOKIE), null, name);
    }
});

test("a state used by a failed callback cannot be retried", async () => {
    const { state, cookie } = await start("google");
    await get(`/auth/google/callback?code=boom&state=${state}`, { cookie });
    assert.equal(await OAuthState.countDocuments({ state }), 0);
});

// ---------- Linking from Settings (Task 3) ----------

function send(method, path, { cookie, body } = {}) {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (body) headers["Content-Type"] = "application/json";
    return fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: "manual" });
}

async function passwordUser(email = "alice@orion.local") {
    const res = await send("POST", "/auth/signup", { body: { email, password: "Passw0rd!" } });
    return { session: cookiePair(res, SESSION_COOKIE), id: (await res.json()).user.id };
}

async function link(provider, session, code) {
    const res = await send("POST", `/auth/${provider}/link`, { cookie: session });
    assert.equal(res.status, 200);
    const { url } = await res.json();
    const state = new URL(url).searchParams.get("state");
    const callback = await get(`/auth/${provider}/callback?code=${code}&state=${state}`, { cookie: cookiePair(res, OAUTH_COOKIE) });
    return { url, state, callback };
}

test("link needs a session, and stores a link state for that user", async () => {
    assert.equal((await send("POST", "/auth/google/link")).status, 401);

    const { session, id } = await passwordUser();
    const res = await send("POST", "/auth/google/link", { cookie: session });
    const { url } = await res.json();
    assert.equal(new URL(url).host, "accounts.google.com");
    const state = new URL(url).searchParams.get("state");
    assert.equal(cookiePair(res, OAUTH_COOKIE), `${OAUTH_COOKIE}=${state}`);
    const saved = await OAuthState.findOne({ state });
    assert.equal(saved.purpose, "link");
    assert.equal(saved.userId.toString(), id);
});

test("linking adds the identity to the logged-in user, even with a different email", async () => {
    const { session, id } = await passwordUser();
    googleUsers.c1 = { sub: "g-1", email: "alice.personal@gmail.test", email_verified: true };
    const { callback } = await link("google", session, "c1");

    assert.equal(callback.headers.get("location"), "/#/settings?signin=linked");
    assert.equal(cookieLine(callback, SESSION_COOKIE), null, "the session is not replaced");
    const identity = await LoginIdentity.findOne({ provider: "google", subject: "g-1" });
    assert.equal(identity.userId.toString(), id);

    const me = await (await get("/auth/me", { cookie: session })).json();
    assert.deepEqual(me.identities, ["google"]);
    assert.equal(me.hasPassword, true);

    // And it now signs in to the same account.
    const { res } = await signIn("google", "c1");
    const again = await (await get("/auth/me", { cookie: cookiePair(res, SESSION_COOKIE) })).json();
    assert.equal(again.id, id);
});

test("linking an identity that belongs to another user is refused", async () => {
    googleUsers.c1 = { sub: "g-1", email: "bob@orion.local", email_verified: true };
    await signIn("google", "c1");
    const { session, id } = await passwordUser();
    const { callback } = await link("google", session, "c1");

    assert.equal(callback.headers.get("location"), "/#/settings?signin=already_linked");
    const identity = await LoginIdentity.findOne({ provider: "google", subject: "g-1" });
    assert.notEqual(identity.userId.toString(), id);
    assert.equal(await LoginIdentity.countDocuments(), 1);
});

test("linking the same identity twice is fine", async () => {
    const { session } = await passwordUser();
    googleUsers.c1 = { sub: "g-1", email: "alice@orion.local", email_verified: true };
    await link("google", session, "c1");
    const { callback } = await link("google", session, "c1");
    assert.equal(callback.headers.get("location"), "/#/settings?signin=linked");
    assert.equal(await LoginIdentity.countDocuments(), 1);
});

test("link-flow failures return to Settings", async () => {
    const { session } = await passwordUser();

    googleUsers.c1 = { sub: "g-1", email: "x@orion.local", email_verified: false };
    assert.equal((await link("google", session, "c1")).callback.headers.get("location"), "/#/settings?signin=unverified_email");

    const res = await send("POST", "/auth/google/link", { cookie: session });
    const state = new URL((await res.json()).url).searchParams.get("state");
    const cancelled = await get(`/auth/google/callback?error=access_denied&state=${state}`, { cookie: cookiePair(res, OAUTH_COOKIE) });
    assert.equal(cancelled.headers.get("location"), "/#/settings?signin=cancelled");
});

test("unlink removes a linked provider; an unlinked one is 404", async () => {
    const { session } = await passwordUser();
    googleUsers.c1 = { sub: "g-1", email: "alice@orion.local", email_verified: true };
    await link("google", session, "c1");

    assert.equal((await send("DELETE", "/auth/identities/github", { cookie: session })).status, 404);
    const res = await send("DELETE", "/auth/identities/google", { cookie: session });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    const me = await (await get("/auth/me", { cookie: session })).json();
    assert.deepEqual(me.identities, []);
    assert.equal((await send("DELETE", "/auth/identities/google")).status, 401);
});

test("the last sign-in method cannot be removed", async () => {
    googleUsers.c1 = { sub: "g-1", email: "new@orion.local", email_verified: true };
    const { res } = await signIn("google", "c1");
    const session = cookiePair(res, SESSION_COOKIE);

    const refused = await send("DELETE", "/auth/identities/google", { cookie: session });
    assert.equal(refused.status, 409);
    assert.deepEqual(await refused.json(), { error: "Add another sign-in method before removing this one." });
    assert.equal(await LoginIdentity.countDocuments(), 1);

    // With a second method linked, the first can go.
    githubUsers.h1 = { id: 42, emails: [{ email: "new@orion.local", primary: true, verified: true }] };
    await link("github", session, "h1");
    assert.equal((await send("DELETE", "/auth/identities/google", { cookie: session })).status, 200);
});

test("linking a different account of the same provider replaces the old one", async () => {
    const { session, id } = await passwordUser();
    googleUsers.c1 = { sub: "g-1", email: "a@gmail.test", email_verified: true };
    googleUsers.c2 = { sub: "g-2", email: "b@gmail.test", email_verified: true };
    await link("google", session, "c1");
    const { callback } = await link("google", session, "c2");

    assert.equal(callback.headers.get("location"), "/#/settings?signin=linked");
    const identities = await LoginIdentity.find({ userId: id }).lean();
    assert.deepEqual(identities.map((i) => i.subject), ["g-2"]);
});
