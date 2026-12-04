# Sign in with Google or GitHub (Problem 7c) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** People can create or open an Orion account with Google or GitHub, and link/unlink those sign-in methods from Settings, without auto-linking by email.

**Architecture:** A hand-written OAuth 2.0 authorization-code flow with PKCE for both providers (`lib/signInProviders.js`), a router mounted under `/auth` (`routes/signIn.js`) that turns a verified provider identity into the existing `orion_session` cookie, and a `LoginIdentity` collection keyed by `(provider, subject)`.

**Tech Stack:** Express 5, Mongoose 9, Node `fetch` and `crypto`, `node --test`; Vite vanilla JS frontend.

**Spec:** `docs/superpowers/specs/2026-12-02-social-sign-in-design.md`

## Global Constraints

- Policy A: an email match with an unlinked identity is refused (`email_taken`); never auto-link by email.
- Match on provider subject (Google `sub`, GitHub numeric id as a string), never on email. Only verified emails (Google `email_verified === true`; GitHub primary **and** verified).
- No new npm dependencies. No Passport.
- Scopes: Google `openid email`; GitHub `user:email`. PKCE `S256` for both.
- `state`: 32 random bytes base64url, single use, 10-minute expiry, stored in `OAuthState` **and** in an httpOnly cookie `orion_oauth` (SameSite=Lax, path `/auth`, max-age 10 min, Secure in production). Both must match.
- Env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_LOGIN_CLIENT_ID`, `GITHUB_LOGIN_CLIENT_SECRET`, optional `OAUTH_REDIRECT_BASE` (default `http://localhost:5173`). Redirect URI = `<base>/auth/<provider>/callback`.
- Redirect reasons (exact): `email_taken`, `already_linked`, `unverified_email`, `cancelled`, `error`; plus `linked` / `unlinked` for success in Settings.
- Logs carry user ids and reasons only: never codes, tokens, verifiers or emails.
- The mentor's `/github/*` flow keeps working unchanged.
- No Claude attribution in commits; commit after the user's review; don't touch `orion-core/src/content_agent/cli.py` and `writer.py`.

## Review Focus

1. **Mixed-case provider email** (`Alice@Orion.local` vs existing `alice@orion.local`) must still be treated as a match and refused. Test in Task 2.
2. **The user cancels on the consent screen** (`?error=access_denied`, no `code`): back to login with a calm "Sign-in was cancelled." and no 500. Test in Task 2.
3. **The provider is down** (fetch throws during token exchange): redirect with `error`, state is consumed, no stack trace in the response. Test in Task 2.
4. **A sign-in `state` arriving at the mentor's `/github/callback`** (or the reverse) must not be consumed by the wrong flow. Test in Task 2 (githubRoutes).
5. **Two first sign-ins with the same new email at the same moment** hit the unique `User.email` index; the loser must get `email_taken`, not a 500. Handled by mapping Mongo error code 11000 to `email_taken`; checked in final review (hard to race in a test).

---

### Task 1: Provider client (`lib/signInProviders.js`)

**Files:**
- Create: `orion-backend-node/lib/signInProviders.js`, `orion-backend-node/test/signInProviders.test.js`

**Interfaces:**
- Produces:
  - `signInConfig(env) -> { redirectBase: string, providers: { google?: {clientId, clientSecret}, github?: {clientId, clientSecret} } }`. A provider is present only if both its id and secret are set.
  - `redirectUri(config, provider) -> string`
  - `pkcePair() -> { verifier: string, challenge: string }`: verifier 32 random bytes base64url, challenge = base64url(SHA-256(verifier)).
  - `buildAuthorizeUrl(config, provider, { state, challenge }) -> string`
  - `exchangeCode(config, provider, { code, verifier, fetchImpl = fetch }) -> Promise<string>` (access token)
  - `fetchIdentity(provider, token, { fetchImpl = fetch }) -> Promise<{ subject: string, email: string }>` (email lower-cased and trimmed)
  - `class UnverifiedEmail extends Error`

- [ ] **Step 1: Write the failing tests** (stubbed `fetchImpl` records calls):
  - `signInConfig` returns only providers with both id and secret; `redirectBase` defaults to `http://localhost:5173`; `OAUTH_REDIRECT_BASE` overrides it (trailing `/` removed).
  - `pkcePair`: the challenge equals base64url SHA-256 of the verifier; two calls differ.
  - `buildAuthorizeUrl` for google: host `accounts.google.com`, path `/o/oauth2/v2/auth`, params `response_type=code`, `scope=openid email`, `client_id`, `redirect_uri=<base>/auth/google/callback`, `state`, `code_challenge`, `code_challenge_method=S256`, `prompt=select_account`.
  - For github: `https://github.com/login/oauth/authorize`, `scope=user:email`, `client_id`, `redirect_uri=<base>/auth/github/callback`, `state`, `code_challenge`, `code_challenge_method=S256`.
  - `exchangeCode` google POSTs form-encoded to `https://oauth2.googleapis.com/token` with `grant_type=authorization_code`, `code`, `client_id`, `client_secret`, `redirect_uri`, `code_verifier`; it returns `access_token`. Github POSTs JSON with `Accept: application/json` to `https://github.com/login/oauth/access_token` including `code_verifier`. A body with `error` or no `access_token` rejects, and the message contains neither the code nor the secret.
  - `fetchIdentity("google")` uses `https://openidconnect.googleapis.com/v1/userinfo`. `{sub:"123", email:"Alice@Orion.local", email_verified:true}` → `{subject:"123", email:"alice@orion.local"}`. `email_verified:false` → rejects with `UnverifiedEmail`.
  - `fetchIdentity("github")` uses `/user` (id `42` → subject `"42"`) and `/user/emails`, picking the entry with `primary && verified`. A primary that isn't verified, or none at all → `UnverifiedEmail`. A non-OK response → rejects.
- [ ] **Step 2: Run** `cd orion-backend-node && node --test test/signInProviders.test.js` → FAIL (module not found).
- [ ] **Step 3: Implement** the module with a `PROVIDERS` table of URLs per provider. Use the GitHub `User-Agent` from `lib/githubOAuth.js` (`OrionAgent/1.0 (learning project)`).
- [ ] **Step 4: Run** the test file → PASS. Then `npm test` → all pass.
- [ ] **Step 5: Commit** `Add Google and GitHub sign-in clients with PKCE` (after the user's review).

### Task 2: Sign in or sign up with a provider

**Files:**
- Create: `orion-backend-node/model/LoginIdentity.js`, `orion-backend-node/routes/signIn.js`, `orion-backend-node/test/signInRoutes.test.js` (own DB `orion_test_signin`)
- Modify: `model/User.js` (password not required), `model/OAuthState.js`, `routes/auto.js` (login on a passwordless account, `/me`), `routes/github.js` (callback only consumes its own states), `server.js`, `test/authRoutes.test.js`, `test/githubRoutes.test.js`, `README.md` (env vars, endpoints, setup)

**Interfaces:**
- Consumes: Task 1's whole API; `setSessionCookie`, `signSession` from `lib/session.js`.
- Produces:
  - `LoginIdentity { provider: "google"|"github", subject: String, userId: ObjectId ref User, email: String }`, timestamps, unique index `{provider: 1, subject: 1}`, index `{userId: 1}`.
  - `OAuthState` adds `purpose: "connect"|"login"|"link"` (default `"connect"`), `provider: String`, `codeVerifier: String`. `userId` is required unless `purpose === "login"`.
  - `createSignInRouter({ config, fetchImpl = fetch, auth = defaultAuth, startLimiter = passThrough }) -> express.Router`, mounted at `/auth` **before** `authRoutes`.
  - `OAUTH_COOKIE = "orion_oauth"` exported from `routes/signIn.js` (Task 3 reuses it).
  - `GET /auth/me` → `{ id, email, hasPassword: boolean, identities: string[] }`.

- [ ] **Step 1: Write the failing tests** in `signInRoutes.test.js`. Build the app with a stub `fetchImpl` that answers token, userinfo, `/user` and `/user/emails` from a per-test table. Don't follow redirects; read `Location` and `Set-Cookie`.
  - `GET /auth/providers` → `{ providers: ["google"] }` when only Google is configured.
  - `GET /auth/google/start` → 302 to `accounts.google.com`. It sets `orion_oauth` (HttpOnly, SameSite=Lax, Path=/auth, Max-Age 600), and an `OAuthState` row exists with `purpose:"login"`, `provider:"google"` and a `codeVerifier`. An unknown provider (`/auth/facebook/start`) → 404. A provider that isn't configured → 404.
  - **New user:** a callback with the matching state and cookie → 302 to `/#/chat`. It sets `orion_session`, which works on `/auth/me` (`hasPassword:false`, `identities:["google"]`). The user has no password, a `LoginIdentity` exists, the `orion_oauth` cookie is cleared, and the state row is gone.
  - **Returning user:** the same subject again (even if its email has changed) → the same user id, with no new user.
  - **Email taken:** an existing password user `alice@orion.local` and Google email `Alice@Orion.local` → 302 to `/#/login?signin=email_taken`. No session cookie, no identity, and the user is unchanged.
  - **Unverified:** `email_verified:false` → `/#/login?signin=unverified_email`.
  - **Cancelled:** `?error=access_denied&state=<s>` → `/#/login?signin=cancelled`.
  - **Refused with `/#/login?signin=error`, each:** no cookie; cookie ≠ query state; unknown state; expired state (`expiresAt` in the past); a state reused after a successful callback; a provider in the URL that differs from the state's provider; token exchange throws.
  - In `authRoutes.test.js`: password login on a user created without a password → 401 `"Invalid email or password."`. `/me` includes `hasPassword:true, identities:[]` for a password user.
  - In `githubRoutes.test.js`: a `purpose:"login"` state sent to `/github/callback` → error redirect, and the row **still exists**.
- [ ] **Step 2: Run** `node --test test/signInRoutes.test.js test/authRoutes.test.js test/githubRoutes.test.js` → the new tests FAIL.
- [ ] **Step 3: Implement.**
  - Callback order:
    1. Clear `orion_oauth`.
    2. `error` param → `cancelled`.
    3. Check that the cookie equals the query `state`.
    4. `findOneAndDelete({ state, provider, purpose: {$in: ["login","link"]} })`, then check expiry.
    5. `exchangeCode`, then `fetchIdentity`.
    6. Identity found → log in. Else a user with this email → `email_taken`. Else create the user and identity → log in.
  - Mongo duplicate-key (11000) on create → `email_taken`. `UnverifiedEmail` → `unverified_email`. Anything else → `error`, logged as `signin callback failed provider=<p> reason=<err.name>`.
  - In `routes/github.js` the callback deletes with `{ state, purpose: "connect" }`.
  - In `auto.js` login: `!user || !user.password` → 401.
  - `server.js`: `startLimiter` = 20 per 15 min per IP on start and callback; `config = signInConfig(process.env)`; log which providers are enabled.
  - README: env vars, endpoints, and the two setup recipes from the spec.
- [ ] **Step 4: Run** the three files → PASS. Then the full Node suite → all pass.
- [ ] **Step 5: Commit** `Sign in or sign up with Google or GitHub` (after the user's review).

### Task 3: Link and unlink sign-in methods

**Files:**
- Modify: `orion-backend-node/routes/signIn.js`, `orion-backend-node/test/signInRoutes.test.js`, `README.md` (endpoint rows)

**Interfaces:**
- Consumes: Task 2's router, models and `OAUTH_COOKIE`.
- Produces: `POST /auth/:provider/link` (auth) → `{ url }`, and sets `orion_oauth`. `DELETE /auth/identities/:provider` (auth) → `{ ok: true }`.

- [ ] **Step 1: Write the failing tests:**
  - `POST /auth/google/link` without a session → 401. With one → `{url}` pointing to Google, the cookie set, and a state with `purpose:"link"` and this `userId`.
  - **Link:** the callback → 302 to `/#/settings?signin=linked`. The identity belongs to the logged-in user, even when the Google email differs from the Orion email. The session cookie is not replaced.
  - **Already linked:** the subject is linked to another user → `/#/settings?signin=already_linked`, and nothing changes.
  - **Same user again:** linking a subject already linked to this user → `linked` (idempotent).
  - Link-flow errors (bad state, unverified email, cancelled) redirect to `/#/settings?signin=<reason>`, not to login.
  - `DELETE /auth/identities/google` removes it → `{ok:true}`, and `/me` no longer lists it. Removing a provider that isn't linked → 404.
  - **Last method:** the user has no password and only Google → 409 `{ error: "Add another sign-in method before removing this one." }`, and the identity is kept.
- [ ] **Step 2: Run** `node --test test/signInRoutes.test.js` → the new tests FAIL.
- [ ] **Step 3: Implement.** The link callback uses `state.userId`; the user must still exist, else `error`. Rate-limit `link` with `startLimiter`.
- [ ] **Step 4: Run** the file → PASS. Then the full Node suite → all pass.
- [ ] **Step 5: Commit** `Link and unlink Google or GitHub sign-in from an account` (after the user's review).

### Task 4: Web client: buttons, messages, Settings section

**Files:**
- Create: `orion-frontend/src/utils/signInView.js`, `orion-frontend/test/signInView.test.js`
- Modify: `orion-frontend/src/api.js`, `src/pages/auth.js` (replace the placeholder `google-btn` handler), `src/pages/settings.js` (new "Sign-in methods" section above GitHub), `README.md`

**Interfaces:**
- Consumes: `/auth/providers`, `/auth/:provider/start`, `/auth/:provider/link`, `DELETE /auth/identities/:provider`, `/auth/me` fields from Tasks 2–3; `hashParams` from `router.js`; `escapeHtml` from `utils/html.js`.
- Produces:
  - `signInMessage(reason: string|null) -> string|null`
  - `providerLabel(provider) -> "Google"|"GitHub"`
  - api: `signInProviders()`, `linkProvider(provider)`, `unlinkProvider(provider)`

- [ ] **Step 1: Write the failing tests** for `signInMessage`, with exact copy:
  - `email_taken` → `"This email already has an Orion account. Log in with your password, then connect it in Settings."`
  - `already_linked` → `"That account is already linked to another Orion user."`
  - `unverified_email` → `"Your email with that provider isn't verified, so Orion can't use it."`
  - `cancelled` → `"Sign-in was cancelled."`
  - `error` → `"Sign-in failed. Please try again."`
  - `linked` → `"Sign-in method connected."`
  - `unlinked` → `"Sign-in method removed."`
  - `null` or an unknown reason → `null`. The HTML-looking reason `<img>` → `null`.
- [ ] **Step 2: Run** `cd orion-frontend && node --test test/signInView.test.js` → FAIL.
- [ ] **Step 3: Implement.**
  - Login/signup page:
    - Fetch the providers. Show "Continue with Google" / "Continue with GitHub" only for configured ones, and hide the divider when none are configured.
    - Clicking one sets `window.location.href = '/auth/<p>/start'` (a navigation, not a form).
    - Show `signInMessage(hashParams(...).get('signin'))` in `#auth-error`.
  - Settings, "Sign-in methods":
    - Password row ("Set" / "Not set").
    - One row per configured provider, with Connect (calls `linkProvider`, then navigates to `url`) or Disconnect (`unlinkProvider`, then reload the section; show the 409 message on failure).
    - The banner comes from `signin=`.
  - All text goes through `escapeHtml` or `textContent`.
- [ ] **Step 4: Run** `npm test` and `npx vite build` → all pass, and the CSP test still passes.
- [ ] **Step 5: Setup and browser check (user).**
  - The user creates the Google OAuth client and the "Orion sign-in" GitHub OAuth App, and puts the four values in `orion-backend-node/.env` themselves. Then restart Node.
  - Check:
    1. A new Google account → lands in chat.
    2. Log out, sign in again → the same conversations.
    3. A Google email that matches a password account → the `email_taken` message.
    4. Settings → connect GitHub, then disconnect it.
    5. Cancel on Google's screen → "Sign-in was cancelled."
    6. The console shows no CSP errors.
- [ ] **Step 6: Commit** `Add Google and GitHub sign-in to the login page and Settings`, with the spec and this plan (after the user's review). Update the fix log.
