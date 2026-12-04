const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

const { AI_OFF_MESSAGE, requireAi } = require("../lib/aiSwitch");

async function withApp(coreUrl, fn) {
    const app = express();
    app.get("/work", requireAi(coreUrl), (req, res) => res.json({ worked: true }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    try {
        await fn(`http://127.0.0.1:${server.address().port}`);
    } finally {
        server.close();
    }
}

test("requireAi without a core URL answers 503 ai_off", async () => {
    assert.equal(
        AI_OFF_MESSAGE,
        "Orion's AI isn't switched on yet. Soon you'll add your own API key in Settings to start chatting.",
    );
    for (const coreUrl of [undefined, ""]) {
        await withApp(coreUrl, async (base) => {
            const res = await fetch(`${base}/work`);
            assert.equal(res.status, 503);
            assert.deepEqual(await res.json(), { error: AI_OFF_MESSAGE, code: "ai_off" });
        });
    }
});

test("requireAi with a core URL passes through", async () => {
    await withApp("http://core.test", async (base) => {
        const res = await fetch(`${base}/work`);
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { worked: true });
    });
});

// server.js can't be started in a test (it connects to MongoDB and listens),
// so pin the order: the AI check must run before chat saves anything.
test("server.js checks AI before chat does any work", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    assert.match(source, /app\.post\("\/chat",\s*auth,\s*requireAi\(ORION_BACKEND_URL\)/);
});
