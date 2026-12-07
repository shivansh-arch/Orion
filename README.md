# 🛰️ Orion — Multi-Agent AI System

**Live:** https://orion-dvpc.onrender.com · open source · bring your own AI key

Orion is an AI research partner. An orchestrator reads each message and hands it to a specialist agent: a **researcher** that searches the web and Wikipedia and reads pages you link, or a **coder** for programming. Conversations are saved and remembered. Connect GitHub and a **developer mentor** reads your real public repos, writes a developer profile and suggests what to build next.

It runs on **your own AI key** (Groq, OpenAI or OpenRouter). Orion tests the key before saving it, stores it encrypted (AES-256-GCM) and never sends it back to the browser, so the site costs nothing to keep open to everyone.

| Homepage (dark) | Chat (light) |
|---|---|
| ![Orion homepage with the 3D Orion constellation](docs/screenshots/home-dark.png) | ![Chat with the 3D planet and starter questions](docs/screenshots/chat-light.png) |
| **Agents (light)** | **Phone** |
| ![The Agents page](docs/screenshots/agents-light.png) | <img src="docs/screenshots/chat-phone.png" alt="Chat on a phone" width="260" /> |

> The free hosting sleeps after 15 minutes without visitors, so the first visit can take about a minute, and the first answer another minute while the AI service wakes up.

### Try it

1. Open the [live site](https://orion-dvpc.onrender.com) and create an account (email, or Continue with Google).
2. **Settings → AI model:** pick a provider and paste an API key. [Groq](https://console.groq.com/keys) has a free tier.
3. Ask anything in **Chat**, or connect GitHub in Settings and open **My Profile**.

### How it is built

Orion uses the ReAct pattern (Thought → Action → Observation): agents call real tools through native function calling rather than just generating text, and a Planner splits multi-step requests into tasks that go through the same pipeline.

It started as a single-user CLI prototype and was rebuilt for many users: the agents were made stateless and wrapped in a FastAPI service, behind a Node.js/Express layer that owns sign-in (httpOnly session cookies), users' encrypted AI keys and persistence (MongoDB), so history survives across requests without leaking between users. A Vite web client sits on top and talks only to the Node API.

## Architecture

```mermaid
flowchart LR
    U[Web client<br/>orion-frontend] -->|session cookie + message| N[Node API<br/>orion-backend-node]
    N <-->|users / conversations / encrypted keys| DB[(MongoDB Atlas)]
    N -->|POST /agent/run + the user's key| P[FastAPI<br/>orion-core]
    P --> O{Orchestrator}
    O -->|research| R[Researcher Agent]
    O -->|code| C[Coder Agent]
    R --> S[Exa + Wikipedia search]
    C --> X[Python in a Docker sandbox<br/>local installs only]
    R --> L[[The user's LLM<br/>Groq / OpenAI / OpenRouter]]
    C --> L
    O --> L
    L --> P --> N --> U
```

The Node API is the only thing a client talks to. It checks the session, loads conversation history from MongoDB, decrypts the user's AI settings and forwards the query with them to the Python API, which routes it to the right agent and returns the answer. The key is used for that one request and never stored by Python. A full request-by-request walkthrough lives in [`REPOSITORY_GUIDE.md`](./REPOSITORY_GUIDE.md).

## Concepts implemented

- ReAct-style tool use via native function/tool calling
- LLM-based task routing across specialist agents
- Plan → Execute decomposition for multi-step requests
- Stateless agent design for safe multi-user, concurrent use
- Conversation memory with automatic summarization
- Persisted, authenticated multi-user chat (httpOnly session cookies, revocable on log-out, + MongoDB)
- Bring your own key: per-user provider, model and API key, tested before saving and encrypted at rest
- GitHub OAuth with an encrypted, per-user token (AES-256-GCM)
- An LLM-written developer profile and a next-project mentor, grounded in the user's real repos
- Defence in depth: strict CSP, SSRF-safe page fetching, rate limits, a locked-down code sandbox
- A hand-written 3D renderer (perspective projection on a 2D canvas) for the homepage constellation and the app's starfield

## Tech stack

**Python — `orion-core/`**
- FastAPI + Uvicorn — HTTP interface consumed by the Node backend
- The user's own provider through an OpenAI-compatible client — Groq, OpenAI or OpenRouter, any model
- Exa API when `EXA_API_KEY` is set, otherwise Wikipedia — web search (the live site uses Wikipedia)
- trafilatura, with a BeautifulSoup fallback — webpage content extraction
- Streamlit — local single-user UI (legacy — see Known Limitations)
- SpeechRecognition + pyttsx3 — optional local voice I/O for `main.py` only (not used by the deployed API)

**Node.js — `orion-backend-node/`**
- Express — HTTP server
- MongoDB Atlas + Mongoose — users, conversations, messages
- bcrypt + signed session cookies (httpOnly, revoked on log-out) — authentication
- Google and GitHub sign-in (OAuth with PKCE)
- AES-256-GCM — encrypts users' AI keys and GitHub tokens

**Frontend — `orion-frontend/`**
- Vanilla JavaScript single-page app with hash routing, served by Vite
- Tailwind CSS v3, built by Vite through PostCSS (`tailwind.config.js` holds the theme); no third-party scripts
- A strict Content-Security-Policy in `index.html`: only Orion's own script files run (`script-src 'self'`), so injected `<script>` tags and `onclick=` handlers are blocked
- Pages: landing, login/signup (with "Continue with Google / GitHub" when configured), chat, agents, settings (AI model, sign-in methods, GitHub, appearance), My Profile
- One shared app shell (`src/components/shell.js`): sidebar, phone bar and a drifting 3D starfield behind every page
- Light and dark mode from one palette (`src/theme/palette.js`): follows the device on the first visit, then remembers the choice, with no flash on load
- The homepage's 3D Orion is the real constellation, placed by each star's sky position and distance from Earth; every animation pauses for reduced motion and hidden tabs
- The Vite dev server proxies `/auth`, `/chat`, `/conversations`, `/github`, `/mentor` and `/settings/ai` to the Node API — it never calls the Python service directly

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
│   ├── middleware/auth.js      # checks the session cookie (a signed JWT)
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
│   ├── public/theme-init.js    # picks light or dark before the page paints
│   └── src/
│       ├── pages/              # landing, auth, chat, agents, profile, settings
│       ├── components/shell.js # shared sidebar, phone bar, space backdrop
│       ├── theme/              # palette and light/dark switching
│       └── utils/              # 3D constellation, starfield, tilt, markdown, view helpers
├── render.yaml                 # Render Blueprint: the two hosted services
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
| GET | `/settings/ai` | Cookie | Your saved provider and model (never the key) |
| PUT | `/settings/ai` | Cookie | Test and save provider, model and API key (encrypted) |
| DELETE | `/settings/ai` | Cookie | Remove your AI key |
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
AI_KEY_SECRET=32-random-bytes-in-base64   # encrypts users' own AI keys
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

`ORION_BACKEND_URL` is the base URL of the Python API — the Node server appends `/agent/run` itself, so don't include it. **Leave it unset and AI is off:** chat, GitHub sync and the mentor answer `503` with `"code": "ai_off"` and a short notice, and save nothing. There is no localhost fallback. **With it set, each user brings their own key:** in Settings → AI model they pick Groq, OpenAI or OpenRouter, a model ID and their API key. Orion tests it with two tiny calls, stores it encrypted with `AI_KEY_SECRET`, and sends it to the Python core with each of that user's requests; users without a key get `409` with `"code": "no_ai_key"`. The Python API never reads `GROQ_API_KEY` (only the local CLI does). The server refuses to start without `MONGO_URI` and `JWT_SECRET`, and without `ORION_INTERNAL_KEY` and `AI_KEY_SECRET` when `ORION_BACKEND_URL` is set.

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
cd orion-frontend && npm test               # Frontend: theme, 3D canvases, shared shell, no dead controls, CSP
```

## Deploy to Render

The deployed site is two Render web services: `orion` (Node serves the built web client and the API from one `https://<service>.onrender.com` address) and `orion-core` (the Python AI core, called only by Node with the internal key). MongoDB Atlas is the database. `render.yaml` describes both; secrets are never in git.

**No owner AI key is ever set there.** Every AI request runs on the user's own provider and key from Settings → AI model. The free plan sleeps after 15 minutes idle, so the first visit after that takes about a minute (and the first AI reply can take another minute while `orion-core` wakes up).

1. **MongoDB Atlas**
   - Create a free M0 cluster (AWS, Singapore, next to Render's region).
   - Create a database user with a generated password.
   - Under Network Access, allow `0.0.0.0/0`: Render's free plan has no fixed IP, so the long random password is what protects the database.
   - Copy the connection string and add `/orion` as the database name: `mongodb+srv://<user>:<password>@<cluster>/orion?retryWrites=true&w=majority`. Without it Node would use a database called `test` and Python one called `orion`, and they would not see each other's data.
2. **Render**
   - New → Blueprint, then pick this repository. Render reads `render.yaml` and asks for the values marked `sync: false`.
   - `MONGO_URI` (asked for both services): the same Atlas string from step 1, ending in `/orion`.
   - `ORION_BACKEND_URL`: leave it empty at first; once `orion-core` is Live, set it to that service's `https://<core>.onrender.com` address and save.
   - `OAUTH_REDIRECT_BASE`: `https://<service>.onrender.com`.
   - `GITHUB_REDIRECT_URI`: `https://<service>.onrender.com/github/callback`.
   - `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and the GitHub values: from steps 3 and 4.
   - Leave `GITHUB_LOGIN_*` empty to hide "Continue with GitHub".
   - `JWT_SECRET`, `GITHUB_TOKEN_KEY`, `AI_KEY_SECRET` and the core's `ORION_INTERNAL_KEY` are generated by Render; `orion` reads the internal key from `orion-core`.
3. **Google**
   - In Google Cloud Console → Credentials, open the OAuth client and add the redirect URI `https://<service>.onrender.com/auth/google/callback`.
   - Then publish the app: Audience (or OAuth consent screen) → Publish. While it's in Testing, only listed test users can sign in.
4. **GitHub**
   - Create an OAuth App named "Orion (production)" for My Profile and the mentor, with callback `https://<service>.onrender.com/github/callback`.
   - For "Continue with GitHub", create another one with callback `…/auth/github/callback`.
   - A GitHub OAuth App has only one callback URL, so the local apps can't be reused.
5. **Deploy**
   - Push to `main`. Render builds the web client, installs Node's dependencies and starts `node orion-backend-node/server.js`, then checks `/health`. `orion-core` installs `requirements-api.txt` and starts uvicorn, then checks `/`.
   - Code running stays off there: the free plan has no Docker, and the code runner refuses to run without it. Never set `ORION_SANDBOX=local` on Render.
   - Users then add their own key in Settings → AI model.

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
- **The built frontend is served by Node.** In production Node serves `orion-frontend/dist` on the same origin as the API; in development the Vite proxy does that job.
- **The CSP is also an HTTP header.** Node sends it on every response with `frame-ancestors 'none'` (`lib/securityHeaders.js`); the `<meta>` tag stays for the Vite dev server, and a test keeps the two in step. It doesn't report violations yet. Styles still allow `'unsafe-inline'` because of a few inline `style=` attributes.
- **Free hosting sleeps.** Both Render services sleep after 15 minutes idle; Node waits up to 90 s for the AI service and says when it is waking up.
- **Code runs only on local installs.** The hosted site has no Docker, so the coder explains code there without running it.
- **No password reset yet.** It needs an email service.
- **Next up:** Claude as a provider (through the official Anthropic SDK).

## Learn more

For a file-by-file walkthrough of how a request actually moves through the system, see [`REPOSITORY_GUIDE.md`](./REPOSITORY_GUIDE.md).

## Author

**Shivansh Gupta**
B.Tech CSE (AI/ML) — Lovely Professional University
GitHub: [@shivansh-arch](https://github.com/shivansh-arch)
