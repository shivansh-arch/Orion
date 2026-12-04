# 🛰️ Orion — Multi-Agent AI System

Orion is a multi-agent AI system built around the ReAct pattern (Thought → Action → Observation). A query comes in, an LLM-based orchestrator decides whether it needs research or code execution, and a specialist agent handles it using real tools — web search, webpage extraction, or Python execution — rather than just generating text. For multi-step requests, a Planner breaks the query into a task list and routes each step through the same pipeline.

The project is also a working example of taking a single-user CLI prototype and rebuilding it for multi-user web use: the original agents were refactored to be stateless, wrapped in a FastAPI service, and put behind a Node.js/Express layer that owns authentication (JWT) and persistence (MongoDB) — so conversation history survives across requests without leaking between users. A Vite-served web client sits on top and talks only to the Node API.

## Architecture

```mermaid
flowchart LR
    U[Web client<br/>orion-frontend] -->|JWT + message| N[Node API<br/>orion-backend-node]
    N <-->|users / conversations| DB[(MongoDB Atlas)]
    N -->|POST /agent/run| P[FastAPI<br/>orion-core]
    P --> O{Orchestrator}
    O -->|research| R[Researcher Agent]
    O -->|code| C[Coder Agent]
    R --> S[Exa + Wikipedia search]
    C --> X[Python execution]
    R --> L[[Groq LLM]]
    C --> L
    O --> L
    L --> P --> N --> U
```

The Node API is the only thing a client talks to. It authenticates the request, loads conversation history from MongoDB, and forwards the query to the Python API, which routes it to the right agent and returns a plain-text answer. A full request-by-request walkthrough lives in [`REPOSITORY_GUIDE.md`](./REPOSITORY_GUIDE.md).

## Concepts implemented

- ReAct-style tool use via native function/tool calling
- LLM-based task routing across specialist agents
- Plan → Execute decomposition for multi-step requests
- Stateless agent design for safe multi-user, concurrent use
- Conversation memory with automatic summarization
- Persisted, authenticated multi-user chat (JWT + MongoDB)
- GitHub OAuth with an encrypted, per-user token (AES-256-GCM)
- An LLM-written developer profile and a next-project mentor, grounded in the user's real repos

## Tech stack

**Python — `orion-core/`**
- FastAPI + Uvicorn — HTTP interface consumed by the Node backend
- Groq (`openai/gpt-oss-20b`), via an OpenAI-compatible client — LLM inference
- Exa API, with a Wikipedia fallback — web search
- trafilatura, with a BeautifulSoup fallback — webpage content extraction
- Streamlit — local single-user UI (legacy — see Known Limitations)
- SpeechRecognition + pyttsx3 — optional local voice I/O for `main.py` only (not used by the deployed API)

**Node.js — `orion-backend-node/`**
- Express — HTTP server
- MongoDB Atlas + Mongoose — users, conversations, messages
- JWT + bcrypt — authentication

**Frontend — `orion-frontend/`**
- Vanilla JavaScript single-page app with hash routing, served by Vite
- Tailwind CSS v3, built by Vite through PostCSS (`tailwind.config.js` holds the theme); no third-party scripts
- A strict Content-Security-Policy in `index.html`: only Orion's own script files run (`script-src 'self'`), so injected `<script>` tags and `onclick=` handlers are blocked
- Pages: landing, login/signup (with "Continue with Google / GitHub" when configured), chat, agents, settings (including sign-in methods), My Profile
- The Vite dev server proxies `/auth`, `/chat`, `/conversations`, `/github` and `/mentor` to the Node API — it never calls the Python service directly

## Project structure

```
Orion/
├── orion-core/                 # Python AI engine
│   ├── api/server.py           # FastAPI — /agent/run, /mentor/sync, /mentor/sessions/*
│   ├── src/
│   │   ├── agents/             # orchestrator, researcher, coder
│   │   ├── mentor/             # GitHub sync, developer profile, mentor sessions
│   │   ├── tools/              # search, webpage fetch, code runner, calculator
│   │   ├── content_agent/      # experimental CLI: GitHub activity → social post drafts
│   │   ├── client.py           # LLM client (Groq, OpenAI-compatible)
│   │   ├── memory.py           # conversation memory + summarization
│   │   └── planner.py          # multi-step plan → execute
│   ├── tests/                  # pytest suite (agents, mentor, API)
│   ├── main.py                 # CLI, with optional voice I/O
│   ├── app.py                  # Streamlit UI (legacy — see Known Limitations)
│   └── requirements.txt
├── orion-backend-node/         # Node.js auth + persistence API
│   ├── server.js               # entry point — mounts /auth, defines /chat and /conversations
│   ├── middleware/auth.js      # JWT verification
│   ├── routes/auto.js          # /auth/signup, /auth/login, /auth/me, /auth/logout
│   ├── routes/signIn.js        # Google / GitHub sign-in (start, callback)
│   ├── routes/github.js        # GitHub connect, callback, status, sync, disconnect
│   ├── routes/mentor.js        # mentor sessions, forwarded to the Python API
│   ├── lib/                    # GitHub OAuth helpers, sign-in providers (PKCE), token encryption
│   ├── model/                  # User, Conversation, Message, GithubConnection, OAuthState
│   └── test/                   # node --test suite
├── orion-frontend/             # Vite web client
│   ├── index.html
│   ├── vite.config.js          # dev server + proxy to the Node API
│   └── src/                    # router, API wrapper, auth helpers, pages/
├── docker-compose.yml          # runs all three services together
└── REPOSITORY_GUIDE.md         # full file-by-file walkthrough
```

## Node API endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/signup` | — | Create an account and log in |
| POST | `/auth/login` | — | Log in: sets the httpOnly `orion_session` cookie |
| GET | `/auth/me` | Cookie | Who is logged in, whether they have a password, and their linked sign-in providers |
| GET | `/auth/providers` | — | Which sign-in providers are configured |
| GET | `/auth/:provider/start` | — | Start "Continue with Google / GitHub" (redirects to the provider) |
| GET | `/auth/:provider/callback` | — | Provider redirects back here; signs in or creates the account |
| POST | `/auth/:provider/link` | Cookie | Start linking Google / GitHub to your account (returns the provider URL) |
| DELETE | `/auth/identities/:provider` | Cookie | Unlink a provider (refused if it is your last way to sign in) |
| POST | `/auth/logout` | Cookie | Log out everywhere (revokes every copy of the session) |
| POST | `/chat` | Cookie | Send a message (creates or continues a conversation) |
| GET | `/conversations` | Cookie | List your conversations |
| GET | `/conversations/:id/messages` | Cookie | Load a conversation's messages |
| DELETE | `/conversations/:id` | Cookie | Delete a conversation |
| POST | `/github/connect` | Cookie | Get the GitHub authorize URL |
| GET | `/github/callback` | OAuth `state` | GitHub sends the user back here |
| GET | `/github/status` | Cookie | Connection, sync progress and profile |
| POST | `/github/sync` | Cookie | Start a sync of the user's public GitHub history |
| DELETE | `/github/connection` | Cookie | Disconnect and delete all synced data |
| POST | `/mentor/sessions` | Cookie | Start a mentor session (first question) |
| POST | `/mentor/sessions/:id/answer` | Cookie | Answer a question; returns the next one or 3 suggestions |
| POST | `/mentor/sessions/:id/revise` | Cookie | Ask for changed suggestions (3 per session) |

## Getting started

Orion runs as three services: the Python API, the Node API, and the web client. Start them in that order — each one expects the one before it to be reachable.

### Environment files

Create `orion-core/.env`:

```
GROQ_API_KEY=your-groq-key
EXA_API_KEY=your-exa-key
ORION_INTERNAL_KEY=same-random-string-as-in-the-node-env
MONGO_URI=same-value-as-in-the-node-env
# only needed for the experimental content_agent:
GITHUB_TOKEN=your-github-token
```

`MONGO_URI` is used by the GitHub sync, the profile and the mentor; use the same database as the Node API. `GROQ_API_KEY` and `EXA_API_KEY` are required — the search tool reads `EXA_API_KEY` at import time, so the API fails to start without it. Get a Groq key at [console.groq.com](https://console.groq.com) and an Exa key at [exa.ai](https://exa.ai).

Create `orion-backend-node/.env`:

```
MONGO_URI=your-mongodb-atlas-uri
JWT_SECRET=any-long-random-string
PORT=5000
ORION_BACKEND_URL=http://127.0.0.1:8000
ORION_INTERNAL_KEY=same-random-string-as-in-the-core-env
# GitHub connect (optional: without the first three, /github answers 503 and the rest works):
GITHUB_CLIENT_ID=from-your-github-oauth-app
GITHUB_CLIENT_SECRET=from-your-github-oauth-app
GITHUB_TOKEN_KEY=32-random-bytes-in-base64
GITHUB_REDIRECT_URI=http://localhost:5173/github/callback
# Google / GitHub sign-in (optional: each provider is on only when both its values are set):
GOOGLE_CLIENT_ID=from-google-cloud-console
GOOGLE_CLIENT_SECRET=from-google-cloud-console
GITHUB_LOGIN_CLIENT_ID=from-your-second-github-oauth-app
GITHUB_LOGIN_CLIENT_SECRET=from-your-second-github-oauth-app
OAUTH_REDIRECT_BASE=http://localhost:5173
```

`ORION_BACKEND_URL` is the base URL of the Python API — the Node server appends `/agent/run` itself, so don't include it. **Leave it unset and AI is off:** chat, GitHub sync and the mentor answer `503` with `"code": "ai_off"` and a short notice, and save nothing. There is no localhost fallback; the deployed site runs this way until users can bring their own API key. The server refuses to start without `MONGO_URI` and `JWT_SECRET`, and without `ORION_INTERNAL_KEY` when `ORION_BACKEND_URL` is set.

`ORION_INTERNAL_KEY` is a shared secret: Node sends it with every request and the Python API rejects calls without it, so nobody can skip Node's login by calling the Python API directly. Use the same value in both files — generate one with `python -c "import secrets; print(secrets.token_urlsafe(32))"`.

### GitHub connect (for My Profile and the mentor)

1. On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. **Homepage URL:** `http://localhost:5173`. **Authorization callback URL:** `http://localhost:5173/github/callback`. It must match `GITHUB_REDIRECT_URI`; change both when you deploy.
3. Copy the **Client ID**, generate a **client secret**, and put both in `orion-backend-node/.env`. Never commit them.
4. Create the token encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and set it as `GITHUB_TOKEN_KEY`. Changing it later makes stored tokens unreadable, so users would have to reconnect.

Orion asks GitHub for **no scopes**, so it can only read what is already public. Any GitHub user can authorize the app; each Orion user connects their own account.

### Sign in with Google or GitHub

Both callbacks go through `/auth`, so they reach Node through the Vite proxy: `<OAUTH_REDIRECT_BASE>/auth/<provider>/callback`.

- **Google:** Google Cloud Console → **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**. Authorized redirect URI: `http://localhost:5173/auth/google/callback`. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`. Orion asks only for `openid email`.
- **GitHub:** a **second** OAuth App (not the mentor one), e.g. "Orion sign-in", with callback `http://localhost:5173/auth/github/callback`. Put its values in `GITHUB_LOGIN_CLIENT_ID` / `GITHUB_LOGIN_CLIENT_SECRET`. It asks for `user:email`, to read your verified primary email.

How it stays safe: accounts are matched on the provider's fixed user id, never on email; only verified emails are accepted; the one-time `state` must match both MongoDB and a short-lived `orion_oauth` cookie (stops login CSRF); PKCE protects the code exchange. If the email already has an Orion account, sign-in is refused rather than auto-linked, because Orion's own signup doesn't verify emails.

### Option A — Docker Compose

From the repo root, with both `.env` files in place:

```bash
docker compose up --build
```

The web client is at http://localhost:5173 and the Node API at http://localhost:5000. The Python API is deliberately not published to the host — only the Node container can reach it. Compose overrides `ORION_BACKEND_URL` and the frontend's proxy target so the containers reach each other by service name.

### Option B — Run each service locally

**1. Python API (`orion-core/`)**

```bash
cd orion-core
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # macOS/Linux
pip install -r requirements.txt
uvicorn api.server:app --reload --port 8000   # if 8000 is taken, pick another port and set ORION_BACKEND_URL to match
```

**2. Node API (`orion-backend-node/`)**

```bash
cd orion-backend-node
npm install
node server.js
```

**3. Web client (`orion-frontend/`)**

```bash
cd orion-frontend
npm install
npm run dev
```

Open http://localhost:5173, sign up, and start chatting.

To test the API without the UI, keep the session cookie in a cookie jar. The login token is only ever sent as the httpOnly `orion_session` cookie, never in a response body:

```bash
curl -c jar -H "Content-Type: application/json" -d '{"email":"you@example.com","password":"Your-pass1"}' http://localhost:5000/auth/login
curl -b jar http://localhost:5000/auth/me
curl -b jar -H "Content-Type: application/json" -d '{"message":"What is ReAct?"}' http://localhost:5000/chat
curl -b jar -X POST http://localhost:5000/auth/logout   # revokes every copy of the session
```

### Running tests

```bash
cd orion-core && python -m pytest tests     # Python: agents, mentor, API
cd orion-backend-node && npm test           # Node: auth, GitHub and mentor routes (needs MongoDB running)
cd orion-frontend && npm test               # Frontend: escaping and page helpers
```

## Developer Mentor

Connect GitHub in **Settings**, then open **My Profile**:

1. **Sync:** Orion reads your public, non-fork repos (up to 100) and their commits (up to 500 per repo) into MongoDB. It runs in the background and the page shows progress. Re-syncs only fetch what changed.
2. **Developer Profile:** facts counted by code (languages, activity, most active repos) plus an LLM judgement: top skills, strengths, gaps and notable repos. Only repo names that really exist are kept.
3. **Suggest my next project:** the mentor asks up to 4 questions, then suggests 3 projects. Each one cites at least one of your real repos and comes with 3 first steps. You can ask for changes 3 times per session.

Security: the GitHub token is encrypted at rest, never reaches the browser, and is never stored by the Python service. Repo text is treated as untrusted data in prompts. All AI text is shown through a sanitising markdown renderer, and everything else is escaped. Disconnecting deletes all of that user's synced data.

The older content agent (`orion-core/src/content_agent/`, GitHub activity → social post drafts) is still a local CLI only (`python -m src.content_agent.cli`) and is not exposed through the web API.

## Known limitations & roadmap

- **The Streamlit UI (`app.py`) is currently broken.** It calls an `Orchestrator.run()` method that no longer exists after the routing refactor. Use the CLI (`main.py`), the web client, or the API directly until it's reconnected to the `route → memory → run_route` flow.
- **Code execution needs Docker.** `run_python_code` runs in a locked-down container (`ORION_SANDBOX=docker`, the default) and refuses to run without Docker. Hosts without Docker, such as most free tiers, need it switched off.
- **The frontend only runs through the Vite dev server.** API calls rely on its proxy, so a static `vite build` needs a reverse proxy (or a configurable API base URL) in front of it.
- **The CSP is a `<meta>` tag for now.** It can't set `frame-ancestors` or report violations; deployment will send it as an HTTP header from Node. Styles still allow `'unsafe-inline'` because of a few inline `style=` attributes.
- **One shared Groq key.** The free tier allows about 8,000 tokens per minute for everyone together; the plan is for each user to bring their own key.
- **Next up:** deployment on Render with bring-your-own-key.

## Learn more

For a file-by-file walkthrough of how a request actually moves through the system, see [`REPOSITORY_GUIDE.md`](./REPOSITORY_GUIDE.md).

## Author

**Shivansh Gupta**
B.Tech CSE (AI/ML) — Lovely Professional University
GitHub: [@shivansh-arch](https://github.com/shivansh-arch)
