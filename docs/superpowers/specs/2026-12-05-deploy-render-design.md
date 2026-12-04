# Problem 8a: Deploy Orion to Render and MongoDB Atlas

Date: 2026-12-05. Status: draft, waiting for the user's approval.

## Intent

Put Orion on the internet so people other than the owner can open it, sign up and sign in. Users will bring their own model API key (decided 2026-12-02, see Problem 8b), so **the deployed site never uses the owner's Groq or Exa keys for anyone**. The user chose to deploy first (approach A). Bring-your-own-key comes right after, and turns chat on.

This is a portfolio project. Success is a public `https://….onrender.com` address where a stranger can sign up with email or Google, see every page, and get a clear "add your own API key" message where AI features would be.

## Goals

- One public HTTPS address serves both the web client and the API (same origin), so the session cookie, the CSP and the sign-in redirects work unchanged.
- MongoDB Atlas (free M0 cluster) is the production database. The local Docker Mongo stays for development and tests.
- Sign-up, login, logout, Google sign-in, Settings (sign-in methods), My Profile and GitHub connect all work on the live site.
- Chat and the mentor return a fixed, friendly message instead of an error, and create nothing in the database while AI is off.
- The CSP is sent as an HTTP header with `frame-ancestors 'none'` (deferred from 7b), along with a few standard security headers.
- Rate limits see each visitor's real IP behind Render's proxy.
- The deployment is described in a committed `render.yaml` (infrastructure as code), with secrets entered in the Render dashboard, never in git.

## Non-goals

- Bring-your-own-key, and deploying the Python service (both Problem 8b).
- The code runner. It needs Docker, which Render can't run inside a service; it stays off.
- Web search (Exa). It stays off until 8b decides how users get search.
- A custom domain, paid plans, keeping services awake, or copying local data to Atlas (production starts empty).

## Anti-goals

- Any owner key (Groq, Exa) set on the deployed service.
- Secrets in git, in logs, or reused from the local `.env` (production gets new JWT, GitHub-token and other secrets).
- Breaking local development: `npm run dev` with the Vite proxy must keep working exactly as now.

## Constraints

- Render free web service: 512 MB RAM, sleeps after 15 minutes idle (about a minute to wake), no private services, no static outbound IP.
- Atlas M0: 512 MB storage. Because Render has no fixed IP, Atlas network access must allow `0.0.0.0/0`, so the database user needs a long random password.
- A GitHub OAuth App has exactly one callback URL, so production needs its own app (or apps) separate from the local ones.
- Google's OAuth client can hold several redirect URIs, so the existing client gets the production one added. The consent screen must be **published** (it is probably in Testing, which blocks anyone not on the test-user list). `openid email` is a non-sensitive scope, so publishing shouldn't need Google's review.
- Accounts and anything with a password or payment details (Render, Atlas, Google Cloud, GitHub) are created and filled in by the user. Claude writes the code, the `render.yaml` and the step-by-step checklist, and verifies the result.

## Approaches considered

- **A. Deploy first without owner keys; AI says "add your own key" (chosen by the user).** Deployment problems surface now, while the change is small.
- **B. Bring-your-own-key first, then deploy.** Chat works on day one, but every deployment surprise lands at the end, tangled with the key feature.

Within A, Claude's call (for the user to check): **deploy only Node, the web client and Atlas now; Python joins in 8b.** Python can't start without a Groq key (`OrionClient()` at import) or an Exa key (`search.py` at import). Making it start keyless is the same refactor 8b needs for per-user keys, so doing it now would be doing 8b twice. Cost if wrong: Python's own deployment issues (dependency size, 512 MB, cold starts) are found in 8b instead of now.

## The design

### One service, one origin

A single Render **web service** runs Node. Its build step installs and builds the web client, then installs Node's production dependencies. In production, Node serves `orion-frontend/dist` as static files next to its API routes. The client uses hash routing (`#/chat`), so only `/` needs to return `index.html`; there's no catch-all route.

- The current `GET /` health JSON moves to `GET /health`. Render's health check uses it.
- API paths keep their current prefixes (`/auth`, `/chat`, `/conversations`, `/github`, `/mentor`), so the client code doesn't change.
- Build caveat: with `NODE_ENV=production` set, `npm ci` skips devDependencies, but Vite and Tailwind are devDependencies. The frontend install must use `--include=dev`.

### AI off when there is no Python service

"AI is on" means `ORION_BACKEND_URL` is set. When it is unset:

- `POST /chat`, `POST /github/sync` and the mentor session routes (`POST /mentor/sessions`, `…/answer`, `…/revise`), which are every route that calls Python, answer `503 {"error": "Orion's AI isn't switched on yet. Soon you'll add your own API key in Settings to start chatting.", "code": "ai_off"}`.
- They answer **before** creating a conversation, a message or a sync record.
- `ORION_INTERNAL_KEY` is required only when `ORION_BACKEND_URL` is set.
- Node logs once at startup: `AI is off: ORION_BACKEND_URL is not set.`
- GitHub connect and disconnect still work, since they're Node-only.
- Local development is unchanged as long as `ORION_BACKEND_URL` is set, which the local `.env` and `docker-compose.yml` already do. Today's fallback to `http://127.0.0.1:8000` is removed: an unset URL now means "off", not "guess localhost". The README says so.

The web client already shows a route's `error` text. Chat prefixes it with "Error: " (`chat.js`), which reads badly for this notice. Claude's call: when the response is a 503 with `"code": "ai_off"`, chat shows the text without the prefix. My Profile's sync and mentor buttons show the server's text as they already do.

### Proxy and cookies

- In production, `app.set("trust proxy", 1)` (exactly one hop: Render's proxy). `req.ip` is then the visitor's IP, and express-rate-limit stops warning about `X-Forwarded-For`.
- Session and OAuth cookies already set `Secure` when `NODE_ENV=production`. No change.

### Security headers (production and development alike)

A small hand-written middleware, like the rest of Orion's security code, so each header is visible:

- `Content-Security-Policy`: the meta tag's policy without the dev-only `ws://localhost:5173`, plus `frame-ancestors 'none'`. The meta tag stays in `index.html` for the Vite dev server. When both are present the browser enforces both, so production gets the stricter of the two.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Strict-Transport-Security: max-age=15552000` (production only).

A test pins the header's directives to the meta tag's, so the two can't drift apart.

### `render.yaml` (Blueprint)

One web service on the free plan, Node 20, auto-deploy from `main`, health check path `/health`.

- **Build command:** `npm ci --prefix orion-frontend --include=dev && npm run build --prefix orion-frontend && npm ci --prefix orion-backend-node --omit=dev`
- **Start command:** `node orion-backend-node/server.js`
- **Env vars with fixed values:** `NODE_ENV=production`.
- **Env vars entered in the dashboard** (`sync: false`, never in git): `MONGO_URI`, `JWT_SECRET`, `GITHUB_TOKEN_KEY`, `OAUTH_REDIRECT_BASE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI`, and optionally `GITHUB_LOGIN_CLIENT_ID` and `GITHUB_LOGIN_CLIENT_SECRET`.
- **Never set:** `ORION_BACKEND_URL`, `GROQ_API_KEY`, `EXA_API_KEY`.

### Setup the user does (Claude writes it up as a numbered checklist with exact values)

1. **Atlas.** Create an M0 cluster, a database user with a generated password, and network access `0.0.0.0/0`. Copy the `mongodb+srv://…/orion` connection string.
2. **Render.** Create a new Blueprint from the GitHub repo, then enter the dashboard secrets. Claude generates `JWT_SECRET` and `GITHUB_TOKEN_KEY` locally into a file and the user pastes them (never in chat).
3. **Google.** Add `https://<app>.onrender.com/auth/google/callback` to the existing OAuth client, then publish the consent screen.
4. **GitHub.** Create an "Orion (production)" OAuth App for the mentor with callback `https://<app>.onrender.com/github/callback`. Optionally, create a production "Orion sign-in" app with callback `…/auth/github/callback`.
5. **Push to `main`.** Render builds and deploys.

### Verification on the live site

- `/health` answers.
- The page loads with no CSP errors, and its response headers include the CSP and the other security headers.
- Email sign-up and login, then logout.
- Google sign-in, including from a second Google account that isn't the owner's.
- Settings shows the sign-in methods; GitHub connect works on My Profile.
- Chat shows the "AI isn't switched on" message, and Atlas has no new conversation.
- A cold start after 15 minutes idle still lets you log in.

## Left to the builder

The exact middleware shape, the test layout (following the existing `node --test` files), how the CSP test reads the meta tag, and the README wording.
