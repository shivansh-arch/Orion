# Problem 7c: Sign in with Google or GitHub (short design)

Status: draft for the user's approval, 2026-12-02. Linking policy A chosen by the user.

## Why

Orion is going public (Problem 8). Most people would rather click "Continue with Google" than make another password, and a provider-verified email is worth more than Orion's unverified signup email.

## Goals

- "Continue with Google" and "Continue with GitHub" on the login page create or open an Orion account and set the same `orion_session` cookie as password login.
- **Policy A:** if the provider's email already belongs to an Orion account that this provider identity isn't linked to, refuse: *"This email already has an Orion account. Log in with your password, then connect Google in Settings."* Linking only happens while logged in.
- Settings gets "Sign-in methods": connect or disconnect Google/GitHub.

## Non-goals / anti-goals

- No auto-linking by email (pre-account hijacking: someone signs up with your address before you do).
- No password reset, no email verification of password signups.
- The mentor's GitHub connection (no scopes, `/github/*`) stays separate and unchanged.
- No new npm dependencies.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. Refuse on email match, link from Settings** (chosen) | Pre-hijacking impossible; costs a Settings section. |
| B. Auto-link and delete the old password | No Settings work; a real password user is surprised. |
| C. Auto-link, keep password | Attacker keeps access. Rejected. |
| Passport.js | Hides the flow we want to understand and adds dependencies; two providers are ~150 lines by hand. |

## Design

**Data**
- `User.password` becomes optional. Password login against an account without one answers the usual 401 "Invalid email or password." (today `bcrypt.compare` would throw a 500).
- New model `LoginIdentity { provider: "google"|"github", subject: String, userId, email, createdAt }`, unique on `(provider, subject)`. `subject` is Google's `sub` / GitHub's numeric user id: never the email, which can change.
- `OAuthState` gains `purpose: "login"|"link"`, `provider`, `codeVerifier` (PKCE); `userId` becomes required only for `link`.

**Flow** (all under `/auth`, so it goes through the existing Vite proxy and later the same origin)
1. `GET /auth/:provider/start` (login) or `POST /auth/:provider/link` (logged in, returns `{url}`): random `state` + PKCE verifier saved in `OAuthState` (10 min, single use), and `state` also set in a short-lived httpOnly `orion_oauth` cookie that binds the flow to this browser (stops login CSRF). Redirect to the provider with `state` and the S256 challenge.
   - Google: scopes `openid email`. GitHub (a **second** OAuth App): scope `user:email`.
2. `GET /auth/:provider/callback`: state must match both the DB row (deleted on read) and the cookie; exchange the code (with the verifier); read the identity:
   - Google: `openidconnect.googleapis.com/v1/userinfo` → `sub`, `email`, `email_verified` (must be true). The token came straight from Google over TLS, so no JWT signature check is needed.
   - GitHub: `/user` → id; `/user/emails` → the **primary, verified** email.
3. Decide:
   - Identity already linked → log in that user.
   - `link` purpose → identity linked to another user? `already_linked` error; else link it to the logged-in user.
   - `login`, email belongs to an existing user → refuse (`email_taken`).
   - Otherwise create the user (no password) + identity → log in.
   - Redirects: success → `/#/chat` (login) or `/#/settings?signin=linked`; errors → `/#/login?signin=<reason>` or `/#/settings?signin=<reason>` with fixed messages per reason (`email_taken`, `already_linked`, `unverified_email`, `error`).
4. `DELETE /auth/identities/:provider` (logged in): refused if it would leave the account with no password and no other identity.
- `GET /auth/providers` → which providers are configured, so the buttons only show when set up. `GET /auth/me` adds `hasPassword` and `identities: ["google", ...]`.
- Env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_LOGIN_CLIENT_ID`, `GITHUB_LOGIN_CLIENT_SECRET`, optional `OAUTH_REDIRECT_BASE` (default `http://localhost:5173`). Callbacks: `<base>/auth/google/callback`, `<base>/auth/github/callback`.
- Start/link/callback are rate-limited like the other auth routes. Logs carry user ids and reasons, never codes, tokens or emails.
- CSP: the start is a top-level navigation (link), not a form post, so `form-action 'self'` doesn't block the redirect.

**Frontend**
- Login/signup page: provider buttons (shown per `/auth/providers`) and the `signin=` error messages.
- Settings: "Sign-in methods" listing password / Google / GitHub with Connect / Disconnect.

**Tests**: Node route tests with stubbed `fetch` (both providers): new user created, existing identity logs in, email match refused, link, already-linked, unverified email refused, state/cookie mismatch refused, expired/reused state refused, disconnect-last-method refused, password login on a passwordless account is 401. Frontend tests for the message mapping.

## Setup the user does (their own accounts, secrets only into `.env`)

- Google Cloud Console → OAuth client (Web), redirect URI `http://localhost:5173/auth/google/callback`.
- GitHub → Developer settings → new OAuth App "Orion sign-in", callback `http://localhost:5173/auth/github/callback`.

## Left to the builder

File split between `lib/` and `routes/`, the exact button styling, test file layout.
