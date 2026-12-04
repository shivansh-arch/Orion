# Deploy Orion to Render (Problem 8a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Orion runs at one public `https://….onrender.com` address (Node serving the built web client plus the API, MongoDB Atlas as the database) with AI switched off, since no owner key is ever set there.

**Architecture:** One Render web service runs `orion-backend-node/server.js`. In production it serves `orion-frontend/dist` and sends the security headers. Routes that call the Python core answer 503 `ai_off` when `ORION_BACKEND_URL` is unset. A committed `render.yaml` describes the service; secrets live in the Render dashboard.

**Tech Stack:** Express 5, `node --test`, Vite 6 build, Render Blueprint (`render.yaml`), MongoDB Atlas M0.

**Spec:** `docs/superpowers/specs/2026-12-05-deploy-render-design.md`

## Global Constraints

- The deployed service never sets `ORION_BACKEND_URL`, `GROQ_API_KEY` or `EXA_API_KEY`.
- AI-off copy, exact: `Orion's AI isn't switched on yet. Soon you'll add your own API key in Settings to start chatting.` Status 503, body `{"error": <copy>, "code": "ai_off"}`.
- Production CSP header = the `index.html` meta policy without `ws://localhost:5173`, plus `frame-ancestors 'none'`.
- Other headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security: max-age=15552000` (production only).
- `app.set("trust proxy", 1)` only in production. The health check moves from `GET /` to `GET /health`.
- Render build: `npm ci --prefix orion-frontend --include=dev && npm run build --prefix orion-frontend && npm ci --prefix orion-backend-node --omit=dev`. Start: `node orion-backend-node/server.js`. Node 20 (`NODE_VERSION=20.19.5`, the local version).
- Local development (Vite proxy plus a `.env` with `ORION_BACKEND_URL`) behaves exactly as before.
- Secrets never go into git, logs or chat. Production secrets are freshly generated, not copied from the local `.env`.
- Commits: only after the user reviews each task. No Claude co-author or "generated with" lines. Never stage `orion-core/src/content_agent/cli.py` or `writer.py`. Push only when the user asks.

## Review Focus

1. **AI off must create nothing.** A chat with AI off must not create a Conversation or a Message (the AI check runs before the handler). Task 1 pins the middleware order in `server.js` with a test that reads the route definition. Task 4 checks Atlas live.
2. **Hashed asset caching.** A redeploy changes the hashed asset names, so `index.html` must not be cached long or users load dead asset URLs. Task 2 tests `Cache-Control: no-cache` on `/` and `immutable` on `/assets/*`.
3. **Missing `dist` in production.** If the build step failed, the service must fail to start loudly, not serve the API with a blank site. Task 2 tests that the static mount throws without `dist/index.html`.
4. **CSP drift.** If the meta tag changes, the header must not silently differ. Task 2 has a test comparing them.
5. **The Google redirect after a cold start.** The sign-in state lives in MongoDB and a cookie, so a service that sleeps and wakes between start and callback still works. This is checked live in Task 4; there's no code test, since nothing is held in memory.

---

### Task 1: AI-off switch

**Files:**
- Create: `orion-backend-node/lib/aiSwitch.js`
- Modify: `orion-backend-node/routes/mentor.js` (the three routes), `orion-backend-node/routes/github.js` (`POST /sync`), `orion-backend-node/server.js` (no URL fallback; the internal key is required only when the URL is set; startup log; `/chat` chain)
- Modify: `orion-frontend/src/utils/answer.js`, `orion-frontend/src/pages/chat.js:239-240`
- Test: `orion-backend-node/test/aiSwitch.test.js` (new), `orion-backend-node/test/mentorRoutes.test.js`, `orion-backend-node/test/githubRoutes.test.js`, `orion-frontend/test/answer.test.js`
- Docs: README (env table: `ORION_BACKEND_URL` unset means AI off; no localhost fallback)

**Interfaces:**
- Produces: `AI_OFF_MESSAGE: string`; `requireAi(coreUrl: string | undefined) => (req, res, next)`, which sends 503 `{ error: AI_OFF_MESSAGE, code: "ai_off" }` when `coreUrl` is falsy and calls `next()` otherwise. Frontend: `chatErrorText(data: {error: string, code?: string}) => string`, which returns `data.error` when `code === "ai_off"` and `"Error: " + data.error` otherwise.

- [ ] **Step 1: Write the failing tests**
  - `aiSwitch.test.js`:
    - "requireAi without a core URL answers 503 ai_off": a tiny app with `requireAi(undefined)` before a handler that would answer 200. Expect 503 and body deep-equal to `{ error: AI_OFF_MESSAGE, code: "ai_off" }`, with the exact copy from Global Constraints.
    - "requireAi with a core URL passes through": expect 200.
    - "server.js checks AI before chat does any work": read `server.js` as text and assert `/app\.post\("\/chat",\s*auth,\s*requireAi\(ORION_BACKEND_URL\)/`. This is Review Focus 1.
  - `mentorRoutes.test.js`: "mentor routes answer ai_off and never call the core when AI is off". Use a second app with `coreUrl: undefined`. POST `/mentor/sessions` and `/mentor/sessions/<32 hex>/answer` with valid text both return 503 `ai_off`, and `coreCalls` stays empty.
  - `githubRoutes.test.js`: "sync answers ai_off when AI is off, before looking for a connection". Use a router with a valid config and `coreUrl: undefined`; the user has no connection. Expect 503 `ai_off`, not 400 "Connect GitHub first."
  - `answer.test.js`: test `chatErrorText` for `ai_off` (no prefix) and for another error (`"Error: "` prefix).

- [ ] **Step 2: Run them and watch them fail**
  Run: `npm test --prefix orion-backend-node` and `npm test --prefix orion-frontend` (Mongo must be running).
  Expected: the new tests fail (module `../lib/aiSwitch` not found; `chatErrorText` is not a function); the old tests still pass.

- [ ] **Step 3: Implement**
  - Write `lib/aiSwitch.js`.
  - In the routers, put `requireAi(coreUrl)` right after `auth` and before the limiter, so an off AI doesn't use up a user's rate limit.
  - In `server.js`:
    - `const ORION_BACKEND_URL = process.env.ORION_BACKEND_URL;` with no fallback, and pass it to both routers.
    - Throw for a missing `ORION_INTERNAL_KEY` only when `ORION_BACKEND_URL` is set.
    - If it's unset, log `AI is off: ORION_BACKEND_URL is not set.` once.
    - Chain: `app.post("/chat", auth, requireAi(ORION_BACKEND_URL), chatLimiter, …)`.
  - In `chat.js`, use `chatErrorText(data)`.

- [ ] **Step 4: Run both suites**
  Expected: all pass (Node 83 + new, frontend 32 + new).

- [ ] **Step 5: Show the diff to the user. After their OK, commit**
  `git commit -m "Switch AI features off when no Python core is configured"`, staging only the files above.

### Task 2: Serve the web client, security headers, proxy

**Files:**
- Create: `orion-backend-node/lib/securityHeaders.js`, `orion-backend-node/lib/webClient.js`
- Modify: `orion-backend-node/server.js`
- Test: `orion-backend-node/test/securityHeaders.test.js`, `orion-backend-node/test/webClient.test.js` (both new)

**Interfaces:**
- Produces:
  - `CONTENT_SECURITY_POLICY: string`
  - `securityHeaders({ production: boolean }) => middleware`
  - `serveWebClient(distDir: string) => express.Router`. It throws `Error("Web client build missing: <distDir>/index.html")` when the file is absent. `/` serves `index.html` with `Cache-Control: no-cache`; `/assets/*` gets `Cache-Control: public, max-age=31536000, immutable`; anything else is not handled (falls through).

- [ ] **Step 1: Write the failing tests**
  - `securityHeaders.test.js`:
    - "CSP header matches the index.html meta policy, minus the dev socket, plus frame-ancestors". Read `../../orion-frontend/index.html`, extract the meta content (same regex as `orion-frontend/test/csp.test.js`), remove ` ws://localhost:5173`, then compare directive sets with `CONTENT_SECURITY_POLICY`. They must be equal apart from the extra `frame-ancestors 'none'`.
    - "headers are sent": nosniff, Referrer-Policy and CSP are present.
    - "HSTS only in production": `production: true` sends HSTS; `false` doesn't.
  - `webClient.test.js`: use a temp dir (`fs.mkdtempSync`) holding `index.html` and `assets/app-abc123.js`.
    - `/` returns 200, an HTML body and `no-cache`.
    - `/assets/app-abc123.js` returns 200 with `immutable`.
    - `/nope` falls through to a 404 handler.
    - `serveWebClient(<empty temp dir>)` throws the missing-build error.

- [ ] **Step 2: Run them and watch them fail**
  Run: `npm test --prefix orion-backend-node`. Expected: the new tests fail (modules not found).

- [ ] **Step 3: Implement the two modules**
  Write them as plain middleware or a Router using `express.static`, with `setHeaders` choosing the cache header by path.

- [ ] **Step 4: Wire them into `server.js`**
  - `const production = process.env.NODE_ENV === "production";`
  - When `production`, call `app.set("trust proxy", 1)`.
  - Mount `app.use(securityHeaders({ production }))` before every route.
  - The health check becomes `GET /health` returning `{ status: "ok" }`.
  - After the API routes, when `production`, add `app.use(serveWebClient(path.join(__dirname, "..", "orion-frontend", "dist")))`.

- [ ] **Step 5: Run the suites, then a local production smoke test**
  1. Run both suites. Expected: all pass.
  2. Run the exact Render build command from the repo root. Expected: `orion-frontend/dist/index.html` exists.
  3. Start `NODE_ENV=production PORT=5055 node orion-backend-node/server.js` with the local `.env`, but with `ORION_BACKEND_URL` emptied for this run.
  4. Check with `curl -i`:
     - `/health` returns 200.
     - `/` returns HTML with the CSP header including `frame-ancestors 'none'`, plus HSTS.
     - `/assets/<a real file>` returns `immutable`.
     - Logged in: `POST /chat` returns 503 `ai_off`, and Mongo's `conversations` count is unchanged.
  5. Stop the server. Check its PID before stopping it.

- [ ] **Step 6: Show the diff to the user. After their OK, commit**
  `git commit -m "Serve the web client from Node in production with security headers"`

### Task 3: Render Blueprint and deploy guide

**Files:**
- Create: `render.yaml` (repo root)
- Modify: `README.md` (a "Deploy to Render" section with the checklist, and the env table)
- Test: `orion-backend-node/test/renderBlueprint.test.js` (new; plain-text checks, no YAML dependency)

**Interfaces:**
- Consumes: the build and start commands, `/health` (Task 2) and the AI switch (Task 1).

- [ ] **Step 1: Write the failing test**
  The test reads `../../render.yaml` as text and asserts:
  - it contains the exact build and start commands from Global Constraints, `healthCheckPath: /health`, `plan: free`, `NODE_ENV` set to `production`, and `NODE_VERSION` `20.19.5`;
  - each of `MONGO_URI JWT_SECRET GITHUB_TOKEN_KEY OAUTH_REDIRECT_BASE GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET GITHUB_REDIRECT_URI` appears with `sync: false`;
  - none of `ORION_BACKEND_URL`, `GROQ_API_KEY` or `EXA_API_KEY` appears anywhere in the file.

- [ ] **Step 2: Run it and watch it fail**
  Expected: ENOENT for `render.yaml`.

- [ ] **Step 3: Write `render.yaml`**
  One `type: web`, `runtime: node` service named `orion`, with `rootDir` left at the repo root and `autoDeploy: true` on branch `main`.

- [ ] **Step 4: Write the README section**
  A numbered checklist from the spec's "Setup the user does": Atlas, Render Blueprint and secrets, Google redirect URI plus publish, the GitHub production app, then push. Give the exact callback URLs as `https://<service>.onrender.com/...`. Say that secrets are generated locally and pasted into the dashboard.

- [ ] **Step 5: Run the test.** Expected: PASS. The whole Node suite stays green.

- [ ] **Step 6: Show the diff to the user. After their OK, commit**
  `git commit -m "Add the Render Blueprint and a deploy guide"`, together with the spec and this plan.

### Task 4: Go live (the user does the account steps; Claude verifies)

No code unless verification finds a bug. Any fix gets a failing test first.

- [ ] **Step 1: Generate the production secrets**
  Generate `JWT_SECRET` (64 random bytes, hex) and `GITHUB_TOKEN_KEY` (32 random bytes, base64) into a file in the user's home folder, outside the repo. Print only the path and the lengths.
- [ ] **Step 2: The user creates the services**
  The user creates the Atlas cluster, user and network access, and the Render Blueprint, then enters the secrets. Claude waits and answers questions. It never types passwords or secrets.
- [ ] **Step 3: The user sets up Google and GitHub**
  Add the production redirect URI to Google, then publish the consent screen. Create the "Orion (production)" GitHub OAuth App.
- [ ] **Step 4: Push to `main`**
  Only on the user's "push". Render deploys; read the deploy log the user shares, or the Render MCP/dashboard if available.
- [ ] **Step 5: Live checks**
  Expected: every check below passes. Record each in the fix log.
  - `/health` answers 200.
  - The response headers include the CSP with `frame-ancestors 'none'` and HSTS.
  - No CSP errors in the console.
  - Email sign-up, login and logout.
  - Google sign-in with a second, non-owner account.
  - Settings sign-in methods.
  - GitHub connect.
  - Chat shows the AI-off text with no "Error:" prefix.
  - Atlas `conversations` count is 0.
  - Logging in after 15+ minutes idle works.
- [ ] **Step 6: Wrap up**
  Update the fix log (Problem 8a section, summary rows, Still open) and memory.
