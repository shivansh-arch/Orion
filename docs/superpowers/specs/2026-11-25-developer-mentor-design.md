# Developer Mentor — design

Status: draft for approval · 2026-11-25

## Intent

Today Orion's content agent is a personal CLI tool wired into the multi-user API (Problem 6): any web user sees the owner's GitHub activity, and `make_post` calls `input()`, which crashes or hangs the API.

We are replacing it with a real product feature. Any Orion user connects their own GitHub account. Orion reads their full **public** history, builds a **Developer Profile**, and uses it to advise them. The edge over generic AI advice: every suggestion is grounded in the person's actual repos and commits.

The first feature on top of the profile is **next-project suggestions**: Orion asks a few questions about what the user wants, then suggests projects that fit their history and fill their gaps. Post writing and open guidance come later on the same base.

## Goals

1. A user connects GitHub with one click and proves the account is theirs.
2. Orion syncs the user's full public history (repos, languages, READMEs, commit messages and dates) and keeps it fresh on request.
3. Orion builds a Developer Profile the user can see on a "My Profile" page.
4. "Suggest my next project": Orion asks up to 4 questions, then gives 3 suggestions grounded in the profile; the user can ask for revisions in plain words.
5. Problem 6's leak and freeze are closed immediately and stay closed.

## Non-goals (this version)

- Private repos. Users who want a repo included make it public.
- Writing posts, open "guidance" chat, posting to LinkedIn. They come later on the same base.
- RAG / embeddings / searching code content. The data model must allow adding it later.
- Reading source code. We store commit metadata and READMEs only.
- GitLab, Bitbucket, LeetCode.
- Automatic background re-syncs on a schedule.

## Anti-goals (failure even if it "works")

- Generic suggestions that don't mention the user's actual repos.
- Anyone building a profile from a GitHub account that isn't theirs.
- GitHub tokens stored in plain text, logged, or sent to the browser.
- Any request that blocks the server waiting for input.
- Content from a user's README steering the AI (prompt injection) into unsafe output.

## Constraints

- Builds on the existing stack: Vite vanilla-JS frontend → Node/Express (owns users, auth, MongoDB) → FastAPI (AI), locked with `X-Orion-Internal-Key` (Problem 4).
- MongoDB is the only database.
- GitHub API limits: 5,000 requests/hour per user token.
- Existing protections stay: rate limits, no user text in logs, DOMPurify rendering, SSRF guard, sandbox.
- The user's uncommitted work in `content_agent/cli.py` and `writer.py` is not touched. The CLI content tool keeps working for local use.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| 1. Live fetch: call GitHub on every request | Simplest, but slow, can't cover full history within rate limits, pays the LLM to reread history every time | Rejected |
| **2. Profile snapshot: sync once, store, build a profile, re-sync on request** | More pieces (sync job, new collections), but fast answers, full history, LLM cost paid once | **Chosen by the user** |
| 3. Full RAG: approach 2 plus embeddings of commits, READMEs and code | Most powerful, but adds a vector store, embedding cost and stored code (privacy) | Later version; approach 2 is designed to extend into it |

Connecting GitHub:

| Option | Trade-off | Decision |
|---|---|---|
| Type a username | No login, but anyone can claim anyone, and unauthenticated limits are 60 requests/hour | Rejected |
| **"Connect with GitHub" OAuth, no scopes (public read only)** | Proves ownership, 5,000 requests/hour per user, can't see private repos even by mistake; needs a GitHub OAuth App | **Chosen by the user** |

Database: **MongoDB** (already in use; GitHub returns JSON; Atlas vector search covers approach 3 later). PostgreSQL rejected: a second database with no need for its strengths.

## Decided by the user

- Option C: a real multi-user feature.
- Approach 2, MongoDB, public repos only, OAuth with no scopes.
- Next-project suggestions: **ask questions first, then suggest.**
- It lives on **its own page in the Orion frontend**, not inside the chat.

## Design

### Phase 0 — temporary guard (ship first)

- `Orchestrator` gets an `enable_content_routes` flag (default `False`).
- `api/server.py` uses the default: the router only knows `research` and `code`, and its prompt lists only those.
- `main.py` (CLI) passes `True`, so the local content tool keeps working.
- Verify: as a non-owner user, "show my github activity" and "make a post" get a research/code answer, no GitHub call, no `input()`.

### Phase 1 — Connect GitHub (Node)

Setup the user does once: register a GitHub OAuth App with callback `http://localhost:5173/github/callback`. New env in `orion-backend-node/.env`: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_TOKEN_KEY` (32 random bytes, base64). Node still starts without them (the rest of Orion keeps working), but every `/github/*` route answers `503 GitHub is not configured`. A missing key never means storing tokens unencrypted.

Flow:

1. Settings page → **Connect GitHub** → `POST /github/connect` (JWT). Node creates a random `state`, stores it with the user id and a 10-minute expiry, returns GitHub's authorize URL (`client_id`, `redirect_uri`, `state`, no `scope`).
2. Browser goes to GitHub; the user approves.
3. GitHub redirects to `GET /github/callback?code&state`. This is a plain browser navigation with **no JWT**, which is why `state` is what ties it to the user. Node: checks and deletes `state` (unknown or expired → error page), exchanges `code` for a token, calls GitHub `/user` for `login` and numeric `id`, encrypts the token (AES-256-GCM), saves `github_connections`, redirects to `/#/profile`.
4. One GitHub account per Orion user and one Orion user per GitHub account (unique index on `githubId`). A second Orion user connecting the same GitHub account is refused.
5. `DELETE /github/connection` disconnects: deletes the token **and** all synced data and profile for that user.
6. Vite proxy adds `/github`.

### Phase 2 — Sync and profile (Python, MongoDB)

- Node starts a sync with `POST /github/sync` (JWT, rate-limited): decrypts the token and calls Python `POST /mentor/sync` with `{userId, githubToken, githubLogin}` over the internal-key channel. Python uses the token for this sync only and never stores it.
- Python gets MongoDB access (`MONGO_URI` in `orion-core/.env`, `pymongo`) for the mentor collections only.
- The sync runs as a FastAPI background task and returns at once; progress goes into `github_syncs` (`status`: `syncing` | `done` | `partial` | `error`, counts, `finishedAt`). Ownership stays clean: Node alone writes `github_connections` (it holds the token), Python alone writes the synced data. The frontend polls `GET /github/status`. After a `done` or `partial` sync the profile is marked `building` before the sync reports finished, so the page keeps polling until the new profile is written.
- What it reads: the user's own non-fork public repos; per repo its languages, README (first ~3,000 characters), and commits authored by the user (message, date, additions/deletions where cheap). Re-syncs fetch only commits after the last sync. GitHub links commits to an account by email, so commits made under an email not on the user's GitHub account won't appear; the profile page says so.
- Limits: watch `X-RateLimit-Remaining`; if it runs low, stop and mark `partial`. Caps on repos and commits per repo are the builder's call (start with 100 repos, 500 commits per repo).
- Profile build after each sync:
  - **Code computes the facts**: language shares by bytes, commits per month, first/last activity per language, most-active repos.
  - **The LLM writes the judgement** from those facts, READMEs and a sample of commit messages: top skills, kinds of projects, strengths, gaps, notable repos with a reason each.
  - Output is JSON validated by a Pydantic model (one retry on invalid output). Repo names in the output must exist in the user's repos, otherwise they are dropped.

Collections (all keyed by `userId`, with indexes on it):

| Collection | One document per | Holds |
|---|---|---|
| `github_connections` | user | `githubId` (unique), `login`, encrypted token (written by Node only) |
| `github_syncs` | user | sync status, counts, last sync time (written by Python only) |
| `github_repos` | repo | name, url, languages, stars, dates, README excerpt |
| `github_commits` | commit | repo, sha, date, message, additions, deletions |
| `developer_profiles` | user | facts + AI judgement + `generatedAt` |
| `mentor_sessions` | session | questions and answers, suggestions, revisions, status |

### Phase 3 — Next-project suggestions

A session is a small state machine stored in `mentor_sessions`, one HTTP call per step, so nothing ever waits on input:

1. `POST /mentor/sessions` → Orion reads the profile and returns its first question.
2. `POST /mentor/sessions/:id/answer {text}` → next question, or, after enough answers (the model says DONE, max 4 questions), the suggestions.
3. `POST /mentor/sessions/:id/revise {text}` → 3 new suggestions taking the feedback into account (max 3 revisions).

Questions are chosen by the AI from the profile (it doesn't ask what the profile already shows), e.g. what the project is for, time available, what to try or avoid.

Each of the 3 suggestions:

- name and one-line pitch
- **why it fits you**, naming the user's real repos (validated against `github_repos`; a suggestion citing no real repo is regenerated once, then dropped)
- skills it builds, especially gaps from the profile
- difficulty and rough time
- first 3 steps

Node exposes these routes (JWT, per-user rate limit, ownership check on session id) and forwards to Python with `userId`. Answers and feedback are user text and follow the existing no-logging rule.

### Frontend

- **Settings**: a GitHub section with Connect / Disconnect and the connected username.
- **New `#/profile` page** (nav link "My Profile"): sync status and a **Re-sync** button, the profile (skills, languages, strengths, gaps, notable repos), then **Suggest my next project**: questions and answers one at a time, then 3 suggestion cards and a "change something" box.
- All AI text is rendered with the existing `renderMarkdown` (marked + DOMPurify).

## Security notes

- Tokens: AES-256-GCM with a random IV per token, key from env; never logged, never returned to the browser, deleted on disconnect.
- OAuth `state` prevents a forged callback from linking an attacker's GitHub to a victim's Orion account.
- README and commit text are untrusted. The mentor has **no tools** (no web fetch, no code run), and its prompts mark repo content as data. Output still goes through DOMPurify.
- Mentor and sync endpoints are rate-limited per user; sync is also refused while one is already running.

## Testing

- Unit: state create/expire/consume; token encrypt/decrypt round trip; sync pagination and the `partial` path with GitHub mocked; profile JSON validation and repo-name filtering; session state machine (question limit, DONE, revision limit, wrong owner).
- Manual end to end: connect the user's own GitHub, sync, view profile, run a suggestion session, revise, disconnect and confirm the data is gone.
- Regression: Problem 6 demo (non-owner asks for activity / a post) no longer touches GitHub or hangs.

## Left to the builder

- Exact caps, timeouts and polling interval.
- Prompt wording, and the exact profile and suggestion JSON fields beyond those listed.
- Page layout details within the existing design system.
- How the CLI content tool and the new mentor share code (they may stay separate in this version).
