// In production Node serves the built web client (orion-frontend/dist) from
// the same origin as the API, so the session cookie, the CSP and the sign-in
// redirects work exactly as they do behind the Vite proxy in development.
// The client uses hash routes (#/chat), so only "/" needs index.html.
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

// Vite puts a content hash in every file name under assets/, so those can be
// cached for good. index.html must always be re-checked, or after a deploy
// browsers would keep asking for asset names that no longer exist.
const ASSETS_CACHE = "public, max-age=31536000, immutable";

function serveWebClient(distDir) {
    const indexFile = path.join(distDir, "index.html");
    // A failed build must stop the deploy, not leave the API running with a blank site.
    if (!fs.existsSync(indexFile)) {
        throw new Error(`Web client build missing: ${indexFile}`);
    }

    const assetsDir = path.join(distDir, "assets") + path.sep;
    return express.static(distDir, {
        cacheControl: false,
        setHeaders(res, filePath) {
            res.setHeader("Cache-Control", filePath.startsWith(assetsDir) ? ASSETS_CACHE : "no-cache");
        },
    });
}

module.exports = { serveWebClient };
