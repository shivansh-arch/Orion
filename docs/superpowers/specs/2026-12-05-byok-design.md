# Problem 8b: Bring Your Own Key (BYOK) — Design

**Status:** draft for approval · 2026-12-05
**Follows:** Problem 8a (deploy, `2026-12-05-deploy-render-design.md`). Live site: https://orion-dvpc.onrender.com

## Intent

Orion is live but its AI is off, because the owner will not pay for strangers' AI calls. Each user brings their own AI account instead: in Settings they pick a provider, type a model ID and paste their own API key. From then on chat, GitHub sync and the mentor work for them, billed to their own key. Users without a key keep seeing the "AI isn't switched on" notice, now pointing them to Settings.

The user's words: "perosn have to use there own model id"; "add your own api key feature". Claude support was discussed and postponed ("we will do it later").

## Goals

1. Settings gets an **AI model** section: provider, model ID, API key, Save, Remove.
2. Saving tests the key and model with a real, tiny call before storing anything, and says plainly what is wrong (bad key, unknown model, model can't use tools / JSON).
3. Every AI feature (chat, GitHub sync's profile build, mentor sessions) runs on the requesting user's provider, model and key.
4. The Python core is deployed on Render, so the live site's AI works.

## Non-goals

- Claude / Anthropic (planned next; the client is shaped so an adapter can be added).
- Any provider beyond Groq, OpenAI and OpenRouter. OpenRouter already reaches most other models with one key.
- Usage tracking, spend limits or billing inside Orion: the provider's own dashboard covers that.
- Paid web search (Exa) on the deployed site.

## Anti-goals (a failure even if it works)

- The owner's Groq or Exa key is used for anyone's request on the deployed site.
- A user's API key appears in plain text anywhere: database, logs, error messages, API responses, the browser after saving.
- The Python core stores or caches a user's key beyond the one request.
- Users can make Orion's server call an address they choose (no custom base URLs; Problem 3's SSRF lesson).
- One user's key is ever used for another user's request.

## Constraints

- Render free tier, Singapore; MongoDB Atlas M0. Free services sleep after 15 minutes idle; the first request after that waits for a cold start.
- Free Render services can't use the private network, so Node reaches Python over its public HTTPS URL, guarded by the existing `X-Orion-Internal-Key` check.
- The deployed Python service has no Docker, so the coder agent's code runner refuses to run code (its default). `ORION_SANDBOX=local` must never be set on Render.
- Existing Node rate limits stay (chat and mentor 20/min per user, sync 3 per 15 min).
- No Claude co-author lines in commits; the user reviews each task before commit and says when to push.

## Approaches considered

- **A. Groq only**, a fixed list of tested Groq models. Safest, but users can't choose their own model.
- **B. Groq, OpenAI and OpenRouter** (all OpenAI-format), free-text model ID with suggestions, key tested on save. **Chosen.** One code path (the `openai` SDK Orion already uses), and OpenRouter covers "any model".
- **C. Any OpenAI-compatible base URL.** Most flexible, but lets users point Orion's server at any address (SSRF risk) and invites broken setups. Rejected.
- Claude: a direct adapter on the official `anthropic` SDK was proposed; postponed by the user.

## Design

### Where the key lives

- **Node owns it.** New Mongo model `AiSettings` (one per user): `userId` (unique), `provider` (`groq` | `openai` | `openrouter`), `model` (string, 1–200 chars, no whitespace), `keyCipher` (AES-256-GCM, same `v1.iv.tag.data` format as the GitHub token), `keyLast4`, timestamps.
- Encryption key: new env var **`AI_KEY_SECRET`** (32 bytes base64, `generateValue: true` on Render), separate from `GITHUB_TOKEN_KEY` so one leak doesn't expose both. `lib/tokenCrypto.js` gets a key-name-neutral error message.
- The key is decrypted only in memory, per request, to forward to Python. It is never returned to the browser: `GET /settings/ai` answers `{ provider, model, keyLast4 }` or `{ configured: false }`.

### Node API (new `routes/aiSettings.js`, all behind `auth`)

| Route | Does |
|---|---|
| `GET /settings/ai` | Current provider, model, `keyLast4`, or `configured: false` |
| `PUT /settings/ai` | Body `{ provider, model, apiKey }`. Validates shape, calls Python `POST /llm/check`; only if that passes, encrypts and upserts. Rate-limited (10 per 15 min per user) |
| `DELETE /settings/ai` | Deletes the user's `AiSettings` |

Errors from the check reach the browser as fixed, plain messages (below), never as the provider's raw text.

### The AI switch

`lib/aiSwitch.js` grows from "is a Python core configured" to "is a core configured **and** does this user have AI settings":
- No `ORION_BACKEND_URL` → 503 `ai_off` (as now).
- Core configured but user has no settings → 409 `no_ai_key`, message: "Add your AI provider and API key in Settings → AI model to start chatting."
- Otherwise it loads and decrypts the settings and attaches `req.aiCredentials = { provider, model, apiKey }` for the route.

Applied to `/chat`, `/github/sync`, and the three mentor session routes, in the same place `requireAi` sits today (after `auth`, before the limiter). The frontend's `chatErrorText` shows both codes without the "Error:" prefix, with a link to Settings for `no_ai_key`.

### Node → Python

Every AI call's JSON body gains `llm: { provider, model, apiKey }`: `/agent/run`, `/mentor/sync`, `/mentor/sessions`, `/answer`, `/revise`. Node logs never include the body (already true: it logs status codes only).

### Python core

- **`OrionClient(provider, model, api_key)`**: base URL from a fixed table — `groq: https://api.groq.com/openai/v1`, `openai: https://api.openai.com/v1`, `openrouter: https://openrouter.ai/api/v1`; unknown provider → `ValueError`. The Groq-only `extra_body` (`include_reasoning`, `reasoning_effort`) is sent only when the provider is Groq. `OrionClient.from_env()` keeps today's Groq-from-`.env` behaviour for the local CLI (`main.py`, `app.py`) only; the API server never reads `GROQ_API_KEY`.
- **`api/server.py`**: no module-level client or orchestrator. Each request builds `OrionClient(**request.llm)` and its `Orchestrator`, used for that request and dropped. Background sync gets the client in its closure, same lifetime as the sync.
- `mentor/profile.py`: no fallback to `OrionClient()`; the caller must pass `llm`.
- **Provider errors** (from the `openai` SDK) map to responses Node can explain: authentication → 401 `bad_key` ("Your API key was rejected by <provider>."), not found → 404 `bad_model` ("<provider> doesn't have the model '<model>'."), rate limit → 429 `rate_limited` ("<provider> says you've hit your rate limit. Try again later."), anything else → 502 `provider_error` ("<provider> didn't answer. Try again."). Python's request validation errors must not echo the `llm` block back (return a fixed 422 message for bad `llm`).
- **`POST /llm/check`** (internal key required): body `{ llm }`. Makes one tiny tool call (a dummy `ping` tool the model must call) and one tiny JSON-format call. Pass → 200. Fails → the error codes above, plus 422 `model_unsuitable` ("This model can't use tools or JSON replies, which Orion needs. Pick a different model.").
- **Web search**: `src/tools/search.py` no longer crashes on import without `EXA_API_KEY`; with no key it uses the existing Wikipedia search. The deployed core sets no `EXA_API_KEY`.
- Logging: never log `llm` or any key; the existing "status only" rule applies.

### Settings page

New card "AI model" on the Settings page:

```
AI model
  Provider   [ Groq ▾ ]        (Groq · OpenAI · OpenRouter)
  Model ID   [ openai/gpt-oss-20b      ]   suggestions per provider
  API key    [ ••••••••••••••••        ]   (password field, never pre-filled)
  [ Test & save ]   [ Remove ]
  ✓ Saved: Groq · openai/gpt-oss-20b · key ends in 1234
  Get a key: Groq console / OpenAI platform / OpenRouter keys (links per provider)
```

Suggestions are only IDs we have run `/llm/check` against (Groq `openai/gpt-oss-20b` at minimum; others added when verified). Saving shows "Testing your key…" while the check runs. Changing provider or model requires re-entering the key (the stored key is never sent back). Errors show the fixed messages above.

### Deployment (render.yaml)

- Second service: `type: web`, `name: orion-core`, `runtime: python`, `plan: free`, `region: singapore`, `rootDir: orion-core`, `buildCommand: pip install -r requirements-api.txt`, `startCommand: uvicorn api.server:app --host 0.0.0.0 --port $PORT`, `healthCheckPath: /`. Env: `ORION_INTERNAL_KEY` (`generateValue: true`), `MONGO_URI` (`sync: false`), `PYTHON_VERSION` pinned.
- New `orion-core/requirements-api.txt`: only what the API imports (no streamlit, pandas, voice packages), to fit the free tier's 512 MB.
- Node service gains `ORION_BACKEND_URL` (`sync: false`, set to the core's `https://…onrender.com` after its first deploy), `ORION_INTERNAL_KEY` (`fromService` → `orion-core`'s value), and `AI_KEY_SECRET` (`generateValue: true`).
- `test/renderBlueprint.test.js` changes: `ORION_BACKEND_URL` is now allowed (as `sync: false` only); `GROQ_API_KEY` and `EXA_API_KEY` stay forbidden everywhere in `render.yaml`.
- Node's core timeout (120 s) stays; a cold start of both services fits inside it. The README's deploy section gets the new steps.

### Privacy page

The "AI features" paragraph is rewritten: your key is stored encrypted, used only for your requests, never shown back; your messages go to the provider you chose; remove the key any time in Settings.

## Left to the builder

- Exact file split inside Node (`lib/aiSettings.js` vs inside the route) and Python (`src/llm_errors.py` or inside `client.py`).
- The exact dummy tool and JSON schema used by `/llm/check`, kept as small as possible.
- Test structure, following the existing suites (`node --test` with Mongo for Node, `pytest tests` with fakes for Python; no real provider calls in tests).
- Any OpenRouter-required headers, if the check shows they are needed.
