# Developer Mentor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close Problem 6 now, then let any Orion user connect their own GitHub, sync their full public history into MongoDB, see a Developer Profile, and get next-project suggestions after a few questions.

**Architecture:** Node owns users, GitHub OAuth and the encrypted token (`github_connections`). Python, called over the internal-key channel, syncs GitHub into MongoDB, builds the profile and runs mentor sessions as a stored state machine (one HTTP call per step, never `input()`). The frontend gets a GitHub section in Settings and a new `#/profile` page.

**Tech Stack:** Python 3.10 + FastAPI + pymongo + Pydantic v2 (tests: pytest, mongomock); Node 20 + Express 5 + Mongoose 9 (tests: built-in `node --test`); Vite vanilla JS; MongoDB 7 (local Docker `orion-mongo`).

**Spec:** `docs/superpowers/specs/2026-11-25-developer-mentor-design.md`

## Global Constraints

- Public repos only; OAuth authorize URL carries **no `scope`**.
- GitHub token: AES-256-GCM, random 12-byte IV per token, key `GITHUB_TOKEN_KEY` (32 bytes, base64); never logged, never sent to the browser, never stored by Python.
- OAuth `state`: random, single use, expires after **10 minutes**.
- One GitHub account per Orion user and one Orion user per GitHub account (unique `githubId`).
- Without `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` / `GITHUB_TOKEN_KEY`, Node still starts; every `/github/*` route answers `503 {"error":"GitHub is not configured."}`.
- Callback URL: `http://localhost:5173/github/callback`.
- Sync: non-fork repos owned by the user; caps `MAX_REPOS = 100`, `MAX_COMMITS_PER_REPO = 500`; README first `3000` characters; stop and mark `partial` when `X-RateLimit-Remaining < 50`.
- Sync status values: `syncing` | `done` | `partial` | `error`. Node writes only `github_connections`; Python writes `github_syncs`, `github_repos`, `github_commits`, `developer_profiles`, `mentor_sessions`.
- Mentor: at most `4` questions, `3` suggestions, `3` revisions; every suggestion cites at least one real repo name.
- The mentor has no tools. Repo text is untrusted data; AI text is rendered only through `renderMarkdown`.
- Existing protections stay: internal key, rate limits, no user text in logs.
- Do not touch the user's uncommitted `orion-core/src/content_agent/cli.py` and `writer.py`.
- Commits: no Claude attribution lines; commit only after the user has reviewed the task.

## Review Focus

1. **User with no public repos or no commits.** Expect the profile to say there isn't enough data, and starting a mentor session to return `409 {"error":"Not enough public GitHub history yet."}`. Test: Task 6, Task 8.
2. **Token revoked on GitHub's side** (GitHub returns 401 mid-sync). Expect sync status `error` with message `GitHub access was revoked. Please reconnect.`, not a crash. Test: Task 5.
3. **Re-sync pressed twice, or in two tabs.** Expect the second request to get `409 {"error":"A sync is already running."}`. Test: Task 7.
4. **Forged, reused or expired OAuth callback, or the same GitHub account connected by a second Orion user.** Expect nothing stored and a redirect to `/#/settings?github=error`. Test: Task 3.
5. **Empty repo or repo without README** (GitHub answers 409 or 404). Expect the repo to be skipped or stored without README, and the sync to continue. Test: Task 4.

---

### Task 1: Temporary guard — content routes off for the web

**Files:**
- Modify: `orion-core/src/agents/orchestrator.py`
- Modify: `orion-core/main.py:9` (`Orchestrator(client)` call)
- Test: `orion-core/tests/test_orchestrator_routes.py`

**Interfaces:**
- Produces: `Orchestrator(client, enable_content_routes: bool = False)`; `Orchestrator.allowed_routes -> tuple[str, ...]` (`("research", "code")` or all four).

- [ ] **Step 1: Write the failing tests** with a fake client whose `chat()` returns a canned string:
  - `test_web_router_never_returns_content_routes`: fake reply `"make_post"`, `Orchestrator(fake).route("make a post")` → `"research"`.
  - `test_web_router_prompt_lists_only_research_and_code`: the system prompt the fake receives contains `research` and `code` and not `show_activity` or `make_post`.
  - `test_web_run_route_refuses_content_route`: `run_route("make_post", ...)` with content routes off raises `ValueError`.
  - `test_cli_router_keeps_content_routes`: `Orchestrator(fake, enable_content_routes=True).route(...)` with fake reply `"show_activity"` → `"show_activity"`.
- [ ] **Step 2: Run** `cd orion-core; python -m pytest tests/test_orchestrator_routes.py -v` → FAIL (unexpected keyword / wrong route).
- [ ] **Step 3: Implement.** Build the router prompt from `allowed_routes`; any reply not in `allowed_routes` falls back to `research`; `run_route` raises `ValueError(f"Route not enabled: {route}")` for a content route when disabled. `main.py` passes `enable_content_routes=True`. `api/server.py` keeps `Orchestrator(client)`.
- [ ] **Step 4: Run** the same command → 4 passed; then `python -m pytest tests -v` → all pass.
- [ ] **Step 5: Manual regression** (services running): as `smoketest@orion.local`, POST `/chat` "show my recent github activity" and "make a linkedin post from my activity" → normal answers, no GitHub items, no 500/502, no `Pick an item` in the Python log.
- [ ] **Step 6: Commit** `orchestrator.py`, `main.py`, the test. Message: `Keep the GitHub content routes out of the web API`.

### Task 2: Token encryption and OAuth helpers (Node, pure functions)

**Files:**
- Create: `orion-backend-node/lib/tokenCrypto.js`
- Create: `orion-backend-node/lib/githubOAuth.js`
- Modify: `orion-backend-node/package.json` (`"test": "node --test test/"`)
- Test: `orion-backend-node/test/tokenCrypto.test.js`, `orion-backend-node/test/githubOAuth.test.js`

**Interfaces:**
- Produces:
  - `encryptToken(plain: string, keyB64: string) -> string` (format `v1.<iv b64>.<tag b64>.<ciphertext b64>`); `decryptToken(stored: string, keyB64: string) -> string` (throws on tamper or wrong key).
  - `buildAuthorizeUrl({ clientId, redirectUri, state }) -> string`.
  - `exchangeCode({ code, clientId, clientSecret, redirectUri, fetchImpl }) -> Promise<string>` (access token; throws when GitHub returns `error` or no token).
  - `fetchGithubUser({ token, fetchImpl }) -> Promise<{ id: number, login: string }>`.
  - `githubConfig(env) -> { clientId, clientSecret, tokenKey, redirectUri } | null` (null when any of the three env vars is missing; `redirectUri` defaults to `http://localhost:5173/github/callback`, overridable by `GITHUB_REDIRECT_URI`).

- [ ] **Step 1: Write failing tests:**
  - crypto: round trip returns the original; two encryptions of the same token differ; flipping one character of the ciphertext makes `decryptToken` throw; a different key throws; a key that isn't 32 bytes throws.
  - OAuth: `buildAuthorizeUrl` contains `client_id`, `redirect_uri`, `state` and **no `scope`** parameter; `exchangeCode` posts to `https://github.com/login/oauth/access_token` with `Accept: application/json` and returns `access_token` (fake fetch); returns error when the body is `{"error":"bad_verification_code"}`; `fetchGithubUser` returns `{id, login}` from `https://api.github.com/user`; `githubConfig({})` is `null`.
- [ ] **Step 2: Run** `cd orion-backend-node; npm test` → FAIL (modules missing).
- [ ] **Step 3: Implement** with `node:crypto` (`createCipheriv('aes-256-gcm', ...)`) and the injected `fetchImpl`.
- [ ] **Step 4: Run** `npm test` → all pass.
- [ ] **Step 5: Commit**: `Add GitHub OAuth and token encryption helpers`.

### Task 3: Connect, callback, status-stub and disconnect routes (Node)

**Files:**
- Create: `orion-backend-node/model/GithubConnection.js` (`userId` unique, `githubId` unique, `login`, `tokenEncrypted`, `connectedAt`)
- Create: `orion-backend-node/model/OAuthState.js` (`state` unique, `userId`, `expiresAt` with TTL index `expireAfterSeconds: 0`)
- Create: `orion-backend-node/routes/github.js`
- Modify: `orion-backend-node/server.js` (mount `/github`), `orion-frontend/vite.config.js` (proxy `/github`)
- Test: `orion-backend-node/test/githubRoutes.test.js` (real Mongo, database `orion_test`, dropped before each test; JWT signed with a test secret)

**Interfaces:**
- Consumes: Task 2 helpers; `middleware/auth.js`.
- Produces: `createGithubRouter({ config, fetchImpl = fetch, coreUrl, internalKey }) -> express.Router` with:
  - `POST /connect` (JWT) → `{ url }`
  - `GET /callback?code&state` (no JWT) → `302` to `/#/profile` on success, `/#/settings?github=error` on any failure
  - `DELETE /connection` (JWT) → deletes the connection **and** the user's `github_syncs`, `github_repos`, `github_commits`, `developer_profiles`, `mentor_sessions` documents → `{ ok: true }`
  - `GET /status` (JWT) → `{ connected: false }` or `{ connected: true, login }` (extended in Task 7)
  - every route → `503 {"error":"GitHub is not configured."}` when `config` is null.

- [ ] **Step 1: Write failing tests:** connect returns a URL whose `state` exists in `OAuthState` for that user; callback with valid state stores an encrypted token (stored value ≠ fake token, decrypts to it), deletes the state, redirects to `/#/profile`; **reused state**, **unknown state**, **expired state** (set `expiresAt` in the past) each redirect to `/#/settings?github=error` and store nothing; a **second Orion user** connecting the same `githubId` is refused; disconnect removes the connection and seeded documents in all five Python collections for that user only; null config → 503 on each route.
- [ ] **Step 2: Run** `npm test` → FAIL.
- [ ] **Step 3: Implement** the models and router; mount in `server.js` with `githubConfig(process.env)`. Add the signup-style limiter to `/github/connect`. Log only `user=` ids, never codes or tokens.
- [ ] **Step 4: Run** `npm test` → all pass.
- [ ] **Step 5: Manual check (needs the user's OAuth App):** Settings → Connect → approve on GitHub → lands on `#/profile`; `github_connections` holds `v1.` ciphertext.
- [ ] **Step 6: Commit**: `Let users connect their GitHub account with OAuth`.

### Task 4: GitHub API client (Python)

**Files:**
- Create: `orion-core/src/mentor/__init__.py`, `orion-core/src/mentor/github_client.py`
- Modify: `orion-core/requirements.txt` (add `pymongo`, `mongomock`)
- Test: `orion-core/tests/test_mentor_github_client.py`

**Interfaces:**
- Produces: `class GitHubClient(token: str, session: requests.Session | None = None)` with
  - `list_repos() -> list[dict]` (GET `/user/repos?affiliation=owner&per_page=100`, all pages, forks removed, at most `MAX_REPOS`)
  - `get_languages(full_name) -> dict[str, int]`
  - `get_readme(full_name) -> str | None` (raw text, first 3000 chars; `None` on 404)
  - `list_commits(full_name, author, since: str | None = None) -> list[dict]` (`{sha, date, message}`; `[]` on 409 empty repo; at most `MAX_COMMITS_PER_REPO`)
  - exceptions `RateLimitLow` (remaining < 50) and `GitHubAuthError` (401).

- [ ] **Step 1: Write failing tests** with a fake session returning canned responses and headers: pagination follows `Link: rel="next"`; forks dropped; cap at 100 repos; README 404 → `None`; commits 409 → `[]`; commit cap 500; `X-RateLimit-Remaining: 10` raises `RateLimitLow`; 401 raises `GitHubAuthError`; every request carries `Authorization: Bearer <token>` and a User-Agent.
- [ ] **Step 2: Run** `cd orion-core; pip install pymongo mongomock; python -m pytest tests/test_mentor_github_client.py -v` → FAIL.
- [ ] **Step 3: Implement** on `requests` with a 10-second timeout.
- [ ] **Step 4: Run** → pass.
- [ ] **Step 5: Commit**: `Add a GitHub API client for the mentor sync`.

### Task 5: Sync job (Python)

**Files:**
- Create: `orion-core/src/mentor/db.py`, `orion-core/src/mentor/sync.py`
- Test: `orion-core/tests/test_mentor_sync.py` (mongomock)

**Interfaces:**
- Consumes: Task 4 `GitHubClient`.
- Produces:
  - `get_db() -> pymongo.database.Database` (from `MONGO_URI`, default database `orion`)
  - `run_sync(db, user_id: str, token: str, login: str, client_factory=GitHubClient, build_profile=None) -> dict` → the final `github_syncs` document `{userId, status, repos, commits, message, startedAt, finishedAt}`; upserts `github_repos` by `(userId, fullName)` and `github_commits` by `(userId, sha)`; re-sync passes `since = previous finishedAt`; calls `build_profile(db, user_id)` when status is `done` or `partial`.
  - `is_syncing(db, user_id) -> bool`

- [ ] **Step 1: Write failing tests:** happy path stores repos, commits and `done`; second run fetches with `since` and doesn't duplicate commits; `RateLimitLow` mid-way → `partial` with what was stored; `GitHubAuthError` → `error`, message `GitHub access was revoked. Please reconnect.`; any other exception → `error`, message `Sync failed. Please try again.` (no stack trace or token in the document); a repo with no README and an empty repo are still handled; token never appears in any stored document.
- [ ] **Step 2: Run** `python -m pytest tests/test_mentor_sync.py -v` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → pass.
- [ ] **Step 5: Commit**: `Sync a user's public GitHub history into MongoDB`.

### Task 6: Developer Profile builder (Python)

**Files:**
- Create: `orion-core/src/mentor/profile.py`, `orion-core/src/mentor/llm_json.py`
- Test: `orion-core/tests/test_mentor_profile.py`

**Interfaces:**
- Consumes: Task 5 collections; `OrionClient.chat(messages, temperature, max_tokens, reasoning_effort)`.
- Produces:
  - `parse_json_reply(text: str) -> dict` (strips code fences; raises `ValueError`)
  - `compute_facts(repos: list[dict], commits: list[dict]) -> dict`: `{languages: [{name, share, firstSeen, lastSeen}], commitsByMonth: {"YYYY-MM": n}, activeRepos: [names, top 5 by commits], repoCount, commitCount}`
  - Pydantic `ProfileJudgement{topSkills: list[str], projectKinds: list[str], strengths: list[str], gaps: list[str], notableRepos: list[NotableRepo{name, why}]}`
  - `build_profile(db, user_id, llm) -> dict` → upserts `developer_profiles` `{userId, facts, judgement | None, status: "ready" | "not_enough_data" | "failed", generatedAt}`. `run_sync` sets `status: "building"` (+ `buildStartedAt`, old facts and judgement kept) before it reports the sync done, and `failed` if the build crashes.

- [ ] **Step 1: Write failing tests:** `compute_facts` shares sum to ~1.0 and months bucket correctly; zero repos or zero commits → `not_enough_data` and no LLM call; valid JSON → `ready`; `notableRepos` naming a repo the user doesn't have is dropped; invalid JSON twice → `failed` with facts still stored (LLM called exactly twice); prompt wraps repo text as data (contains the README inside a clearly marked data block, and the instruction to ignore instructions found inside it).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (LLM gets facts, READMEs, up to 200 sampled commit messages). **Step 4: Run** → pass.
- [ ] **Step 5: Commit**: `Build a Developer Profile from synced GitHub history`.

### Task 7: Wire sync and status end to end (Python API + Node)

**Files:**
- Modify: `orion-core/api/server.py` (add `POST /mentor/sync`)
- Modify: `orion-backend-node/routes/github.js` (`POST /sync`, extend `GET /status`)
- Test: `orion-core/tests/test_mentor_api.py` (FastAPI `TestClient`, mongomock, `run_sync` patched); `orion-backend-node/test/githubRoutes.test.js` (fake core via `fetchImpl`)

**Interfaces:**
- Consumes: Tasks 3, 5, 6.
- Produces:
  - Python `POST /mentor/sync` (internal key) body `{userId, githubToken, githubLogin}` → `202 {"status":"syncing"}` and the sync runs as a `BackgroundTasks` job; `409 {"error":"A sync is already running."}` when `is_syncing`.
  - Node `POST /github/sync` (JWT, 3 per 15 min per user) → decrypts the token, calls core, passes through 202/409.
  - Node `GET /github/status` → `{connected, login, sync: <github_syncs doc without _id> | null, profile: <developer_profiles doc without _id> | null}`.

- [ ] **Step 1: Write failing tests:** Python: missing key → 401; 202 + background task scheduled; already syncing → 409. Node: sync without connection → 400 `Connect GitHub first.`; sync forwards the **decrypted** token and the internal key header to the core URL; core 409 passes through; status returns sync + profile documents for that user only.
- [ ] **Step 2: Run** both suites → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Manual:** connected account → Re-sync via `POST /github/sync` → poll `/github/status` until the sync is `done` and the profile is no longer `building`; profile `ready` with a new `generatedAt`.
- [ ] **Step 6: Commit**: `Run GitHub syncs from Node and report their status`.

### Task 8: Mentor sessions (Python)

**Files:**
- Create: `orion-core/src/mentor/sessions.py`
- Test: `orion-core/tests/test_mentor_sessions.py` (mongomock, fake LLM)

**Interfaces:**
- Consumes: Task 6 `developer_profiles`, `parse_json_reply`.
- Produces:
  - `start_session(db, user_id, llm) -> dict` → `{sessionId, status: "asking", question}`
  - `answer(db, session_id, user_id, text, llm) -> dict` → `{status: "asking", question}` or `{status: "suggested", suggestions}`
  - `revise(db, session_id, user_id, text, llm) -> dict` → `{status: "suggested", suggestions, revisionsLeft}`
  - Pydantic `Suggestion{name, pitch, whyItFits, reposCited: list[str] (min 1), skills: list[str], difficulty: Literal["beginner","intermediate","advanced"], timeEstimate: str, firstSteps: list[str] (exactly 3)}`
  - exceptions `NotEnoughHistory`, `SessionNotFound` (also for another user's session), `SessionStateError`.

- [ ] **Step 1: Write failing tests:** start without a `ready` profile → `NotEnoughHistory`; model reply `DONE` after 2 answers → suggestions; 4th answer forces suggestions even if the model asks more; returns exactly 3 suggestions; a suggestion citing an unknown repo triggers one regeneration, and is dropped if still invalid; another user's session id → `SessionNotFound`; `revise` before suggestions or after 3 revisions → `SessionStateError`; answers over 2000 characters rejected.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit**: `Add next-project mentor sessions`.

### Task 9: Mentor endpoints (Python API + Node)

**Files:**
- Modify: `orion-core/api/server.py`
- Create: `orion-backend-node/routes/mentor.js`; modify `server.js` (mount `/mentor`), `orion-frontend/vite.config.js` (proxy `/mentor`)
- Test: `orion-core/tests/test_mentor_api.py`, `orion-backend-node/test/mentorRoutes.test.js`

**Interfaces:**
- Consumes: Task 8.
- Produces (Python, internal key; Node mirrors them with JWT and adds `userId`, limiter 20 per minute per user):
  - `POST /mentor/sessions` `{userId}` → Task 8 `start_session` result
  - `POST /mentor/sessions/{id}/answer` `{userId, text}` → `answer` result
  - `POST /mentor/sessions/{id}/revise` `{userId, text}` → `revise` result
  - Errors: `NotEnoughHistory` → 409 `Not enough public GitHub history yet.`; `SessionNotFound` → 404; `SessionStateError` → 409 with its message; text over 2000 → 422 in Python, 413 in Node.

- [ ] **Step 1: Write failing tests** for each mapping above, plus: Node never forwards a `userId` from the request body (always the JWT's); Node logs no answer text.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → pass.
- [ ] **Step 5: Commit**: `Expose mentor sessions through the Node API`.

### Task 10: Frontend — Settings GitHub section and My Profile page

**Files:**
- Modify: `orion-frontend/src/api.js`, `orion-frontend/src/router.js` (`'#/profile'`, protected), `orion-frontend/src/pages/settings.js`, the nav blocks in `chat.js`, `agents.js`, `settings.js` (add "My Profile")
- Create: `orion-frontend/src/pages/profile.js`

**Interfaces:**
- Consumes: Tasks 3, 7, 9 routes.
- Produces: `api.js` functions `githubConnect()`, `githubStatus()`, `githubSync()`, `githubDisconnect()`, `mentorStart()`, `mentorAnswer(id, text)`, `mentorRevise(id, text)`.

- [ ] **Step 1: Implement Settings:** GitHub section with Connect (navigates to the returned URL) or `Connected as <login>` + Disconnect (confirm in-page, not `confirm()`); show an error banner when the hash has `?github=error`.
- [ ] **Step 2: Implement `profile.js`:** not connected → link to Settings; status line + Re-sync button (polls `githubStatus()` every 3 s while the sync is `syncing` or the profile is `building`; shows "Writing your profile…" over the old profile while building; stops polling if either has been in progress for over 30 minutes); profile sections (skills, languages, strengths, gaps, notable repos); `not_enough_data` message; note that commits under emails not on the GitHub account don't show; "Suggest my next project" flow: one question at a time with an answer box, then 3 suggestion cards and a "change something" box with revisions left. All AI text through `renderMarkdown`; all other dynamic text escaped.
- [ ] **Step 3: Build** `cd orion-frontend; npx vite build` → no errors.
- [ ] **Step 4: Browser check (user):** connect, sync, view profile, run a session, revise once, disconnect → profile page shows "not connected" and the data is gone.
- [ ] **Step 5: Commit**: `Add the GitHub settings section and the My Profile page`.

### Task 11: Docs and fix log

**Files:**
- Modify: `README.md` (env vars `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_TOKEN_KEY`, `GITHUB_REDIRECT_URI`, `MONGO_URI` in `orion-core/.env`; how to register the OAuth App; the feature section replacing "Content agent (experimental)" for the web; Node tests `npm test`)
- Update: the Security & Bug Fix Log doc (Problem 6 row, section, decisions, diagram, Still open)

- [ ] **Step 1: Update README.** **Step 2: Full test run** `cd orion-core; python -m pytest tests -v` and `cd orion-backend-node; npm test` → all pass. **Step 3: Commit** the README and the spec/plan docs: `Document the Developer Mentor feature`. **Step 4:** update the fix log.
