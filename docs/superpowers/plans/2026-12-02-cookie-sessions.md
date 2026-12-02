# Cookie Sessions (Problem 7a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the login JWT from `localStorage` into an httpOnly cookie that logout can really revoke.

**Architecture:** Node sets an `orion_session` cookie holding a JWT with an `sv` (session version) claim. The auth middleware reads only that cookie and checks `sv` against `User.sessionVersion`; logout increments the version and clears the cookie. The frontend stops touching the token and asks `GET /auth/me` who is logged in.

**Tech Stack:** Node 20 + Express 5 + Mongoose 9 + `cookie-parser` (new dependency), tests with `node --test` (needs MongoDB at `127.0.0.1:27017`); Vite vanilla JS frontend, tests with `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-cookie-sessions-design.md`

## Global Constraints

- Cookie name `orion_session`; flags `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age` 7 days; `Secure` only when `NODE_ENV=production`.
- The JWT never appears in a response body, and the `Authorization: Bearer` header is no longer accepted.
- JWT claims: `id`, `email`, `sv`; expiry `7d`.
- `User.sessionVersion`: Number, default `0`.
- The open `app.use(cors())` is removed.
- The old `localStorage` key `orion_jwt` is deleted on first load.
- Existing protections stay: rate limits, no user text in logs, 401 for any auth failure (never 500).
- Do not touch `orion-core/src/content_agent/cli.py` and `writer.py`.
- Commits: no Claude attribution lines; commit only after the user has reviewed the task.
- Test databases: `auth` tests use `orion_test_auth`, so they don't collide with `githubRoutes.test.js` (`orion_test`), because `node --test` runs files in parallel.

## Review Focus

1. **Wrong password at login.** Today the 401 handler in `api.js` turns it into "Session expired. Please log in again." Expect "Invalid email or password." Test: Task 2.
2. **Logged out in another tab** (the cookie is revoked, the page is still open). Expect the next request to land on the login page with no request loop. Test: Task 2.
3. **Cookie for a deleted user, garbage cookie, or an id that isn't an ObjectId.** Expect 401, not 500. Test: Task 1.
4. **Old `localStorage` token after the upgrade.** Expect it to be deleted and the user to see the login page. Test: Task 2.
5. **Secure flag.** Expect it set in production and unset on http localhost (otherwise local login silently breaks). Test: Task 1.

---

### Task 1: Backend cookie sessions

**Files:**
- Create: `orion-backend-node/lib/session.js`
- Modify: `orion-backend-node/middleware/auth.js`, `orion-backend-node/model/User.js`, `orion-backend-node/routes/auto.js`, `orion-backend-node/server.js`, `orion-backend-node/routes/mentor.js`, `orion-backend-node/routes/github.js`, `orion-backend-node/package.json`
- Create test: `orion-backend-node/test/authRoutes.test.js`
- Modify tests: `orion-backend-node/test/githubRoutes.test.js`, `orion-backend-node/test/mentorRoutes.test.js`

**Interfaces:**
- Produces, in `lib/session.js`:
  - `SESSION_COOKIE = "orion_session"`, `SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000`
  - `sessionCookieOptions(env = process.env) -> { httpOnly, sameSite: "lax", path: "/", maxAge, secure }`
  - `signSession(user, secret) -> string`, where `user` is `{ _id, email, sessionVersion }`
  - `setSessionCookie(res, token)`, `clearSessionCookie(res)`
- Produces, in `middleware/auth.js`: `createAuth({ findUser })`, where `findUser(id)` resolves `{ email, sessionVersion } | null`. `module.exports` stays the default middleware (backed by `User`), so `require("./middleware/auth")` keeps working; `module.exports.createAuth` is the factory.
- Produces: `createGithubRouter({ ..., auth })` and `createMentorRouter({ ..., auth })` accept an optional `auth` middleware (default: the real one).
- Produces routes: `POST /auth/signup` (201, sets the cookie, body `{ message, user: { id, email } }`), `POST /auth/login` (200, sets the cookie, body `{ message, user: { id, email } }`), `GET /auth/me` (`{ id, email }`), `POST /auth/logout` (`{ ok: true }`, clears the cookie, increments `sessionVersion`).

- [ ] **Step 1: Write the failing tests** in `test/authRoutes.test.js`. Mount `cookieParser()`, `express.json()` and `/auth` on a test app against `orion_test_auth`, and drop that database before each test.
  - `signup sets an httpOnly session cookie and returns no token`: the status is 201; `set-cookie` contains `orion_session=`, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`, and **not** `Secure`; the body has `user.email` and no `token` key.
  - `login sets the cookie and /auth/me returns the user`: log in, send the cookie to `/auth/me`, and get `{ id, email }`.
  - `wrong password is 401 Invalid email or password and sets no cookie`.
  - `logout revokes every copy of the token`: save the cookie; `POST /auth/logout` returns 200 and a `set-cookie` that clears `orion_session`; `/auth/me` with the saved cookie is 401.
  - `a bearer header alone is refused`: `Authorization: Bearer <valid token>` and no cookie is 401.
  - `a stale sv is refused`: sign a token with `sv: 0` and set the user's `sessionVersion` to 1, so `/auth/me` is 401.
  - `bad cookies are 401, never 500`: for a garbage string, a token signed with the wrong secret, a token whose `id` is `"not-an-id"`, and a token for a deleted user, `/auth/me` is 401.
  - `sessionCookieOptions sets Secure only in production`: `secure` is `true` for `{ NODE_ENV: "production" }` and `false` for `{}`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd orion-backend-node && node --test test/authRoutes.test.js`
Expected: FAIL (no `lib/session.js`, no `/auth/me`).

- [ ] **Step 3: Implement it.**
  - `npm install cookie-parser`.
  - Add `sessionVersion: { type: Number, default: 0 }` to `User`.
  - Write `lib/session.js` as specified in Interfaces.
  - `createAuth`: read `req.cookies?.[SESSION_COOKIE]`, then `jwt.verify`, then `findUser(decoded.id)`. Send 401 `{ error: "Authentication required." }` when any of these hold:
    - the cookie is missing
    - verification fails
    - `findUser` throws (e.g. a CastError for an id that isn't an ObjectId)
    - the user is `null`
    - `user.sessionVersion !== decoded.sv`

    Otherwise set `req.user = { id: decoded.id, email: user.email }`.
  - In `routes/auto.js`: signup and login call `setSessionCookie(res, signSession(user, JWT_SECRET))`; add `/me` and `/logout` (both behind auth). Logout does `$inc: { sessionVersion: 1 }`.
  - In `server.js`: add `app.use(cookieParser())` before the routes, delete the `cors` require and `app.use(cors())`, and run `npm uninstall cors`.
  - In `routes/github.js` and `routes/mentor.js`: take `auth` from options, defaulting to `require("../middleware/auth")`.

- [ ] **Step 4: Move the existing tests to cookies.**
  - `githubRoutes.test.js`: create real `User` documents for its users (with `sessionVersion: 0`), send `Cookie: orion_session=<signSession(...)>` instead of the bearer header, and mount `cookieParser()`.
  - `mentorRoutes.test.js`: pass `auth: createAuth({ findUser: async () => ({ email: "x@orion.local", sessionVersion: 0 }) })`, send the cookie, and mount `cookieParser()`. It still needs no database.

- [ ] **Step 5: Run the whole Node suite.**

Run: `cd orion-backend-node && npm test`
Expected: all pass (39 existing + the new auth tests).

- [ ] **Step 6: Commit** (after the user's review): `Keep the login session in an httpOnly cookie that logout revokes`.

### Task 2: Frontend uses the session cookie

**Files:**
- Modify: `orion-frontend/src/auth.js`, `orion-frontend/src/api.js`, `orion-frontend/src/router.js`, `orion-frontend/src/pages/auth.js`, `README.md` (the "test the API without the UI" line)
- Create test: `orion-frontend/test/session.test.js`

**Interfaces:**
- Consumes: Task 1 routes and bodies.
- Produces, in `auth.js`:
  - `loadSession(fetchImpl = fetch) -> Promise<{id, email} | null>`: calls `GET /auth/me` and caches the result.
  - `setSession(user)`, `currentUser()`, `isAuthenticated() -> boolean`, `getUserEmail() -> string`. The name is kept so the five pages don't change.
  - `clearLegacyToken(storage = localStorage)`: removes `orion_jwt`.
  - `endSession()`: clears the cache and goes to `#/login` (no network).
  - `logout()`: sends `POST /auth/logout`, then calls `endSession()`.
- Produces, in `api.js`: `request(url, options, { on401 = endSession } = {})`. `login`, `signup` and `loadSession` pass `on401: null`, so a 401 there is returned to the caller.

- [ ] **Step 1: Write the failing tests** in `test/session.test.js`. Use stub `fetch` functions and a fake storage object.
  - `loadSession caches the user on 200`: afterwards `isAuthenticated()` is true and `getUserEmail()` is the email.
  - `loadSession is null on 401`: `isAuthenticated()` is false.
  - `clearLegacyToken removes orion_jwt only`: other keys stay.
  - `login 401 returns the server's error and does not end the session`: the stub fetch answers 401 `{ error: "Invalid email or password." }`; `api.login` resolves to that body and `endSession` is not called.
  - `a 401 on a normal request ends the session without calling /auth/logout`: the stub records URLs; after `getConversations()` gets a 401, no URL contains `/auth/logout` and `isAuthenticated()` is false.

- [ ] **Step 2: Run them and see them fail**

Run: `cd orion-frontend && npm test`
Expected: FAIL (`loadSession` is not exported).

- [ ] **Step 3: Implement it.**
  - `api.js`: drop the `Authorization` header.
  - `router.js`: `initRouter` does `clearLegacyToken()` and `await loadSession()` once before the first `handleRoute`.
  - Login page: on success call `setSession(data.user)` and go to `#/chat`. Signup is already logged in by its cookie, so drop the auto-login call.
  - `getToken`, `setToken` and `removeToken` are removed.

- [ ] **Step 4: Run the tests and the build.**

Run: `cd orion-frontend && npm test && npx vite build`
Expected: all pass, and the build succeeds.

- [ ] **Step 5: Update `README.md`.** The no-UI API example becomes `curl -c jar -b jar` against `/auth/login`, then `/chat` with the same jar.

- [ ] **Step 6: Browser check (user).** It should behave like this:
  - Log in; DevTools → Application shows the `orion_session` cookie marked HttpOnly and nothing in Local Storage.
  - A wrong password says "Invalid email or password."
  - Log out in one tab, click something in a second tab, and you land on the login page.
  - Chat, My Profile and the mentor still work.

- [ ] **Step 7: Commit** (after the user's review): `Use the session cookie in the web client` together with the spec and this plan. Then update the fix log (a Problem 7a section, summary rows, tick "Move the JWT from localStorage to an httpOnly cookie").
