// "Sign in with Google / GitHub": the OAuth 2.0 authorization-code flow with
// PKCE, written by hand so every step is visible. routes/signIn.js decides
// what to do with the identity; this file only talks to the providers.
//
// This is a separate GitHub OAuth App from the mentor's (lib/githubOAuth.js):
// sign-in needs the `user:email` scope, the mentor connection has no scopes.
const crypto = require("node:crypto");

const DEFAULT_REDIRECT_BASE = "http://localhost:5173";
const USER_AGENT = "OrionAgent/1.0 (learning project)";

const PROVIDERS = {
    google: {
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        scope: "openid email",
        extraParams: { response_type: "code", prompt: "select_account" },
        envId: "GOOGLE_CLIENT_ID",
        envSecret: "GOOGLE_CLIENT_SECRET",
    },
    github: {
        authorizeUrl: "https://github.com/login/oauth/authorize",
        tokenUrl: "https://github.com/login/oauth/access_token",
        scope: "user:email",
        extraParams: {},
        envId: "GITHUB_LOGIN_CLIENT_ID",
        envSecret: "GITHUB_LOGIN_CLIENT_SECRET",
    },
};

// The provider says the address isn't verified, so it proves nothing about who owns it.
class UnverifiedEmail extends Error {
    constructor() {
        super("provider email is not verified");
        this.name = "UnverifiedEmail";
    }
}

function signInConfig(env) {
    const providers = {};
    for (const [name, spec] of Object.entries(PROVIDERS)) {
        if (env[spec.envId] && env[spec.envSecret]) {
            providers[name] = { clientId: env[spec.envId], clientSecret: env[spec.envSecret] };
        }
    }
    const redirectBase = (env.OAUTH_REDIRECT_BASE || DEFAULT_REDIRECT_BASE).replace(/\/+$/, "");
    return { redirectBase, providers };
}

function redirectUri(config, provider) {
    return `${config.redirectBase}/auth/${provider}/callback`;
}

// PKCE: the code is useless without the verifier, which never leaves the server.
function pkcePair() {
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    return { verifier, challenge };
}

function buildAuthorizeUrl(config, provider, { state, challenge }) {
    const spec = PROVIDERS[provider];
    const url = new URL(spec.authorizeUrl);
    const params = {
        ...spec.extraParams,
        client_id: config.providers[provider].clientId,
        redirect_uri: redirectUri(config, provider),
        scope: spec.scope,
        state,
        code_challenge: challenge,
        code_challenge_method: "S256",
    };
    for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
    }
    return url.toString();
}

async function exchangeCode(config, provider, { code, verifier, fetchImpl = fetch }) {
    const { clientId, clientSecret } = config.providers[provider];
    const fields = {
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri(config, provider),
    };
    const request = provider === "google"
        ? {
            headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
            body: new URLSearchParams({ ...fields, grant_type: "authorization_code" }).toString(),
        }
        : {
            headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": USER_AGENT },
            body: JSON.stringify(fields),
        };

    const response = await fetchImpl(PROVIDERS[provider].tokenUrl, { method: "POST", ...request });
    const body = await response.json();
    if (!response.ok || body.error || !body.access_token) {
        // Only the provider's error code: never the code, verifier or secret.
        throw new Error(`${provider} token exchange failed: ${body.error || response.status}`);
    }
    return body.access_token;
}

async function getJson(url, token, fetchImpl) {
    const response = await fetchImpl(url, {
        headers: { Accept: "application/json", Authorization: `Bearer ${token}`, "User-Agent": USER_AGENT },
    });
    if (!response.ok) {
        throw new Error(`identity lookup failed: ${response.status}`);
    }
    return response.json();
}

function normalise(email) {
    return String(email).trim().toLowerCase();
}

// Returns the provider's stable user id (never the email, which can change) and its verified email.
async function fetchIdentity(provider, token, { fetchImpl = fetch } = {}) {
    if (provider === "google") {
        const info = await getJson("https://openidconnect.googleapis.com/v1/userinfo", token, fetchImpl);
        if (info.email_verified !== true || !info.email || !info.sub) {
            throw new UnverifiedEmail();
        }
        return { subject: String(info.sub), email: normalise(info.email) };
    }

    const user = await getJson("https://api.github.com/user", token, fetchImpl);
    const emails = await getJson("https://api.github.com/user/emails", token, fetchImpl);
    const primary = Array.isArray(emails) && emails.find((entry) => entry.primary && entry.verified && entry.email);
    if (!primary || user.id == null) {
        throw new UnverifiedEmail();
    }
    return { subject: String(user.id), email: normalise(primary.email) };
}

module.exports = {
    PROVIDER_NAMES: Object.keys(PROVIDERS),
    signInConfig,
    redirectUri,
    pkcePair,
    buildAuthorizeUrl,
    exchangeCode,
    fetchIdentity,
    UnverifiedEmail,
};
