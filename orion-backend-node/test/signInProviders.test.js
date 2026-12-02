const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const {
    signInConfig,
    redirectUri,
    pkcePair,
    buildAuthorizeUrl,
    exchangeCode,
    fetchIdentity,
    UnverifiedEmail,
} = require("../lib/signInProviders");

const ENV = {
    GOOGLE_CLIENT_ID: "g-id",
    GOOGLE_CLIENT_SECRET: "g-secret",
    GITHUB_LOGIN_CLIENT_ID: "gh-id",
    GITHUB_LOGIN_CLIENT_SECRET: "gh-secret",
};
const CONFIG = signInConfig(ENV);

// Answers each URL from `routes`; records every call.
function stubFetch(routes) {
    const calls = [];
    const fetchImpl = async (url, options = {}) => {
        calls.push({ url: String(url), options });
        const route = routes[String(url)];
        if (!route) throw new Error(`unexpected fetch ${url}`);
        const { status = 200, body } = route;
        return { ok: status >= 200 && status < 300, status, json: async () => body };
    };
    return { fetchImpl, calls };
}

test("signInConfig keeps only providers with both id and secret", () => {
    const config = signInConfig({ GOOGLE_CLIENT_ID: "g-id", GOOGLE_CLIENT_SECRET: "g-secret", GITHUB_LOGIN_CLIENT_ID: "gh-id" });
    assert.deepEqual(Object.keys(config.providers), ["google"]);
    assert.deepEqual(config.providers.google, { clientId: "g-id", clientSecret: "g-secret" });
    assert.equal(config.redirectBase, "http://localhost:5173");
    assert.deepEqual(signInConfig({}).providers, {});
});

test("OAUTH_REDIRECT_BASE overrides the base and loses its trailing slash", () => {
    const config = signInConfig({ ...ENV, OAUTH_REDIRECT_BASE: "https://orion.example.com/" });
    assert.equal(config.redirectBase, "https://orion.example.com");
    assert.equal(redirectUri(config, "github"), "https://orion.example.com/auth/github/callback");
});

test("pkcePair: challenge is base64url SHA-256 of the verifier, and pairs differ", () => {
    const a = pkcePair();
    const b = pkcePair();
    assert.match(a.verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(a.challenge, crypto.createHash("sha256").update(a.verifier).digest("base64url"));
    assert.notEqual(a.verifier, b.verifier);
});

test("buildAuthorizeUrl for google", () => {
    const url = new URL(buildAuthorizeUrl(CONFIG, "google", { state: "st", challenge: "ch" }));
    assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    const p = url.searchParams;
    assert.equal(p.get("response_type"), "code");
    assert.equal(p.get("scope"), "openid email");
    assert.equal(p.get("client_id"), "g-id");
    assert.equal(p.get("redirect_uri"), "http://localhost:5173/auth/google/callback");
    assert.equal(p.get("state"), "st");
    assert.equal(p.get("code_challenge"), "ch");
    assert.equal(p.get("code_challenge_method"), "S256");
    assert.equal(p.get("prompt"), "select_account");
});

test("buildAuthorizeUrl for github", () => {
    const url = new URL(buildAuthorizeUrl(CONFIG, "github", { state: "st", challenge: "ch" }));
    assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
    const p = url.searchParams;
    assert.equal(p.get("scope"), "user:email");
    assert.equal(p.get("client_id"), "gh-id");
    assert.equal(p.get("redirect_uri"), "http://localhost:5173/auth/github/callback");
    assert.equal(p.get("state"), "st");
    assert.equal(p.get("code_challenge"), "ch");
    assert.equal(p.get("code_challenge_method"), "S256");
});

test("exchangeCode for google posts a form with the verifier", async () => {
    const { fetchImpl, calls } = stubFetch({ "https://oauth2.googleapis.com/token": { body: { access_token: "tok" } } });
    const token = await exchangeCode(CONFIG, "google", { code: "the-code", verifier: "ver", fetchImpl });
    assert.equal(token, "tok");
    assert.equal(calls[0].options.method, "POST");
    assert.match(calls[0].options.headers["Content-Type"], /application\/x-www-form-urlencoded/);
    const form = new URLSearchParams(String(calls[0].options.body));
    assert.equal(form.get("grant_type"), "authorization_code");
    assert.equal(form.get("code"), "the-code");
    assert.equal(form.get("client_id"), "g-id");
    assert.equal(form.get("client_secret"), "g-secret");
    assert.equal(form.get("redirect_uri"), "http://localhost:5173/auth/google/callback");
    assert.equal(form.get("code_verifier"), "ver");
});

test("exchangeCode for github posts JSON with the verifier", async () => {
    const { fetchImpl, calls } = stubFetch({ "https://github.com/login/oauth/access_token": { body: { access_token: "tok" } } });
    const token = await exchangeCode(CONFIG, "github", { code: "the-code", verifier: "ver", fetchImpl });
    assert.equal(token, "tok");
    assert.equal(calls[0].options.headers.Accept, "application/json");
    const body = JSON.parse(calls[0].options.body);
    assert.equal(body.client_id, "gh-id");
    assert.equal(body.client_secret, "gh-secret");
    assert.equal(body.code, "the-code");
    assert.equal(body.code_verifier, "ver");
    assert.equal(body.redirect_uri, "http://localhost:5173/auth/github/callback");
});

test("exchangeCode rejects an error body without leaking the code or secret", async () => {
    for (const provider of ["google", "github"]) {
        const url = provider === "google" ? "https://oauth2.googleapis.com/token" : "https://github.com/login/oauth/access_token";
        for (const route of [{ body: { error: "bad_verification_code" } }, { body: {} }, { status: 400, body: { error: "invalid_grant" } }]) {
            const { fetchImpl } = stubFetch({ [url]: route });
            await assert.rejects(
                exchangeCode(CONFIG, provider, { code: "the-code", verifier: "ver", fetchImpl }),
                (err) => !err.message.includes("the-code") && !err.message.includes("secret"),
            );
        }
    }
});

const USERINFO = "https://openidconnect.googleapis.com/v1/userinfo";

test("fetchIdentity google returns sub and a lower-cased email", async () => {
    const { fetchImpl, calls } = stubFetch({ [USERINFO]: { body: { sub: "123", email: " Alice@Orion.local ", email_verified: true } } });
    assert.deepEqual(await fetchIdentity("google", "tok", { fetchImpl }), { subject: "123", email: "alice@orion.local" });
    assert.equal(calls[0].options.headers.Authorization, "Bearer tok");
});

test("fetchIdentity google refuses an unverified email", async () => {
    for (const body of [{ sub: "123", email: "a@b.co", email_verified: false }, { sub: "123", email: "a@b.co" }]) {
        const { fetchImpl } = stubFetch({ [USERINFO]: { body } });
        await assert.rejects(fetchIdentity("google", "tok", { fetchImpl }), UnverifiedEmail);
    }
});

test("fetchIdentity github uses the primary verified email", async () => {
    const { fetchImpl, calls } = stubFetch({
        "https://api.github.com/user": { body: { id: 42, login: "alice" } },
        "https://api.github.com/user/emails": {
            body: [
                { email: "old@orion.local", primary: false, verified: true },
                { email: "Alice@Orion.local", primary: true, verified: true },
            ],
        },
    });
    assert.deepEqual(await fetchIdentity("github", "tok", { fetchImpl }), { subject: "42", email: "alice@orion.local" });
    assert.ok(calls.every((c) => c.options.headers["User-Agent"]));
});

test("fetchIdentity github refuses when the primary email is not verified, or there is none", async () => {
    for (const emails of [[{ email: "a@b.co", primary: true, verified: false }, { email: "c@d.co", primary: false, verified: true }], []]) {
        const { fetchImpl } = stubFetch({
            "https://api.github.com/user": { body: { id: 42 } },
            "https://api.github.com/user/emails": { body: emails },
        });
        await assert.rejects(fetchIdentity("github", "tok", { fetchImpl }), UnverifiedEmail);
    }
});

test("fetchIdentity rejects a non-OK response", async () => {
    const { fetchImpl } = stubFetch({ [USERINFO]: { status: 401, body: {} } });
    await assert.rejects(fetchIdentity("google", "tok", { fetchImpl }), (err) => !(err instanceof UnverifiedEmail));
});
