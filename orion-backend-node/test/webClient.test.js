const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");

const { serveWebClient } = require("../lib/webClient");

let dist;
let server;
let base;

test.before(async () => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), "orion-dist-"));
    fs.mkdirSync(path.join(dist, "assets"));
    fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html><title>Orion</title>");
    fs.writeFileSync(path.join(dist, "assets", "app-abc123.js"), "console.log('orion');");

    const app = express();
    app.use(serveWebClient(dist));
    app.use((req, res) => res.status(404).json({ error: "Not found." }));
    server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
    server.close();
    fs.rmSync(dist, { recursive: true, force: true });
});

test("/ serves index.html and is never cached long", async () => {
    const res = await fetch(`${base}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    assert.match(await res.text(), /<title>Orion<\/title>/);
});

test("hashed assets are cached for a year", async () => {
    const res = await fetch(`${base}/assets/app-abc123.js`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=31536000, immutable");
});

test("anything else falls through to the next handler", async () => {
    const res = await fetch(`${base}/nope`);
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: "Not found." });
});

test("a missing build refuses to start", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "orion-empty-"));
    try {
        assert.throws(() => serveWebClient(empty), {
            message: `Web client build missing: ${path.join(empty, "index.html")}`,
        });
    } finally {
        fs.rmSync(empty, { recursive: true, force: true });
    }
});
