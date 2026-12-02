# Problem 7a: Cookie sessions (short design)

Approved by the user on 2026-12-02.

## Why

Orion will be used by other people once it is deployed on Render (Problem 8). Today the login JWT sits in `localStorage`, where any script on the page can read it, and it can't be revoked for 7 days. One XSS bug would therefore mean a stolen account for a week. Problem 7 hardens this in three steps, done in order: **7a cookie sessions** (this doc), 7b Content-Security-Policy, 7c Google/GitHub sign-in.

## Goals

- Page scripts can't read the session token.
- Logging out really ends the session, including any copy of the token.
- Other websites can't make logged-in requests to Orion.

## Non-goals

- The CSP (7b), social sign-in (7c), email verification (7c), and deployment settings (Problem 8).

## Approaches

| Approach | Trade-off |
|---|---|
| **httpOnly cookie holding the JWT, plus a per-user `sessionVersion`** (chosen) | Small change. Keeps stateless JWTs and adds revocation with one indexed user read per request. |
| Server-side session store (e.g. sessions in Mongo, express-session) | Full control, but a new dependency and a new collection, and every request becomes a session lookup anyway. |
| Keep `localStorage`, rely on the CSP only | No backend change, but one CSP gap or a bad dependency still leaks the token. |

The user approved the first.

## Design

- **Cookie.** Login and signup set `orion_session` to the JWT with `HttpOnly`, `SameSite=Lax`, `Path=/`, a 7-day `Max-Age`, and `Secure` when `NODE_ENV=production` (plain-http localhost can't use Secure cookies). The token is no longer in any response body.
- **Auth middleware.** It reads only the cookie; the `Authorization: Bearer` header is no longer accepted, so there is a single way in. It checks the JWT and then that its `sv` claim equals the user's current `sessionVersion`; otherwise it answers 401.
- **`sessionVersion`.** A new number on `User`, starting at 0. It goes into the JWT as `sv`.
- **`GET /auth/me`** (auth required) returns `{ id, email }`.
- **`POST /auth/logout`** (auth required) increments `sessionVersion` and clears the cookie. Every existing copy of the token stops working.
- **CORS.** The open `app.use(cors())` is removed. The browser reaches Node through the Vite proxy in development and on the same domain in production.
- **Frontend.** `auth.js` drops token handling. On start, the app calls `/auth/me` once and caches `{ id, email }`. The router waits for that before deciding protected/public pages, and pages read the email from the cache. Logout calls `/auth/logout`. On first load the old `localStorage` key `orion_jwt` is deleted, so everyone logs in once.
- **Tests.** Node: cookie flags, no token in the body, `/me`, logout revoking an old token, a bearer header alone being refused, and a token with a stale `sv` being refused. Frontend: the session cache helpers.

## Left to the builder

Exact file layout, cookie helper names, and how the router shows a brief loading state while `/auth/me` answers.
