const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

const { CONTENT_SECURITY_POLICY, securityHeaders } = require("../lib/securityHeaders");

// "a b; c d" -> Map { a => "b", c => "d" }
function directives(policy) {
    return new Map(policy.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
        const [name, ...values] = part.split(/\s+/);
        return [name, values.join(" ")];
    }));
}

async function headersFor(production) {
    const app = express();
    app.use(securityHeaders({ production }));
    app.get("/x", (req, res) => res.json({ ok: true }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    try {
        return (await fetch(`http://127.0.0.1:${server.address().port}/x`)).headers;
    } finally {
        server.close();
    }
}

test("CSP header matches the index.html meta policy, minus the dev socket, plus frame-ancestors", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "..", "orion-frontend", "index.html"), "utf8");
    const meta = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    assert.ok(meta, "index.html has a CSP meta tag");

    const expected = directives(meta[1].replace(" ws://localhost:5173", ""));
    expected.set("frame-ancestors", "'none'");
    assert.deepEqual(directives(CONTENT_SECURITY_POLICY), expected);
});

test("headers are sent", async () => {
    const headers = await headersFor(false);
    assert.equal(headers.get("content-security-policy"), CONTENT_SECURITY_POLICY);
    assert.equal(headers.get("x-content-type-options"), "nosniff");
    assert.equal(headers.get("referrer-policy"), "strict-origin-when-cross-origin");
});

test("HSTS only in production", async () => {
    assert.equal((await headersFor(true)).get("strict-transport-security"), "max-age=15552000");
    assert.equal((await headersFor(false)).get("strict-transport-security"), null);
});

test("Express does not announce itself", async () => {
    // x-powered-by tells attackers which framework to look up exploits for.
    assert.equal((await headersFor(true)).get("x-powered-by"), null);
});
