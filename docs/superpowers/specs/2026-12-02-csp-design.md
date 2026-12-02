# Problem 7b: Content-Security-Policy (short design)

Approved by the user on 2026-12-02.

## Why

Orion will be used by other people (Problem 8). Problem 2 made the markdown renderer safe (`marked` + `DOMPurify`) and 7a moved the session into an httpOnly cookie. A CSP is the second wall: even if some future bug lets HTML into the page, the browser refuses to run scripts that aren't Orion's own files.

## Goals

- `script-src 'self'`: only Orion's own script files run. No inline scripts, no `on*=` handlers, no `eval`, no third-party script hosts.
- The site looks and works the same.

## Non-goals

- Removing the ~15 inline `style=` attributes (styles keep `'unsafe-inline'`; injected CSS is low risk next to scripts).
- Headers that a `<meta>` CSP can't carry (`frame-ancestors`, reporting). They come with the HTTP header at deployment (Problem 8).

## Approaches

| Approach | Trade-off |
|---|---|
| **Build Tailwind with Vite, strict `script-src 'self'`** (chosen) | Same look, no third-party script; adds a build step and dev dependencies. Tailwind's own docs say the CDN is not for production. |
| Keep the Tailwind CDN and allow `cdn.tailwindcss.com` plus a hash for the inline config | No build change, but any script on that host can run on Orion, and the CDN version is unpinned. |
| No CSP | Nothing to do, but no second wall. |

## Design

- Tailwind **v3** (the version the CDN serves), with `@tailwindcss/forms` and `@tailwindcss/container-queries`, `postcss` and `autoprefixer`, all as dev dependencies.
- `tailwind.config.js` holds exactly the theme that `index.html` sets today (`darkMode: "class"`, colors, borderRadius, spacing, fontFamily, fontSize); `content` covers `index.html` and `src/**/*.js`.
- `src/styles.css` starts with the three `@tailwind` directives; `main.js` already imports it. The duplicate `<link>` to `styles.css` in `index.html` is removed.
- `index.html` loses the CDN `<script>` and the inline config `<script>`, and gains:

  ```
  default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self';
  form-action 'self'; connect-src 'self' ws://localhost:5173;
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  font-src https://fonts.gstatic.com; img-src 'self' data:
  ```

  `ws://localhost:5173` is the Vite dev server's live-reload socket; the production header (Problem 8) drops it.
- Test `test/csp.test.js` reads `index.html`: the policy is present; `script-src` is exactly `'self'`; no `'unsafe-inline'`/`'unsafe-eval'` for scripts; `object-src 'none'`; every `<script>` has a `src`; no `cdn.tailwindcss.com`.

## Left to the builder

Exact dependency versions within Tailwind v3, and PostCSS config file format.
