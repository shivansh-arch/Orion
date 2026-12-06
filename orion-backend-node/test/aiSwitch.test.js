const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");

const { AI_OFF_MESSAGE, NO_KEY_MESSAGE, requireAi } = require("../lib/aiSwitch");

const USER = "6b05e38475144e2cb81a3563";
const CREDENTIALS = { provider: "groq", model: "openai/gpt-oss-20b", apiKey: "gsk_live_secret_key_9876" };

// A store that knows one user's settings; anyone else has none.
function storeWith(settings) {
    const loads = [];
    return {
        loads,
        async load(userId) {
            loads.push(userId);
            return userId === USER ? settings : null;
        },
    };
}

async function withApp(coreUrl, store, fn, userId = USER) {
    const app = express();
    app.get("/work", (req, res, next) => {
        req.user = { id: userId };
        next();
    }, requireAi(coreUrl, store), (req, res) => res.json({ worked: true, llm: req.aiCredentials }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    try {
        await fn(`http://127.0.0.1:${server.address().port}`);
    } finally {
        server.close();
    }
}

test("requireAi without a core URL answers 503 ai_off and never reads settings", async () => {
    assert.equal(AI_OFF_MESSAGE, "Orion's AI is switched off on this server.");
    for (const coreUrl of [undefined, ""]) {
        const store = storeWith(CREDENTIALS);
        await withApp(coreUrl, store, async (base) => {
            const res = await fetch(`${base}/work`);
            assert.equal(res.status, 503);
            assert.deepEqual(await res.json(), { error: AI_OFF_MESSAGE, code: "ai_off" });
        });
        assert.deepEqual(store.loads, []);
    }
});

test("requireAi answers 409 no_ai_key when the user has no settings", async () => {
    assert.equal(NO_KEY_MESSAGE, "Add your AI provider and API key in Settings → AI model to start chatting.");
    await withApp("http://core.test", storeWith(null), async (base) => {
        const res = await fetch(`${base}/work`);
        assert.equal(res.status, 409);
        assert.deepEqual(await res.json(), { error: NO_KEY_MESSAGE, code: "no_ai_key" });
    });
});

test("requireAi attaches the user's credentials", async () => {
    const store = storeWith(CREDENTIALS);
    await withApp("http://core.test", store, async (base) => {
        const res = await fetch(`${base}/work`);
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { worked: true, llm: CREDENTIALS });
    });
    assert.deepEqual(store.loads, [USER]);
});

test("requireAi never lends one user's key to another", async () => {
    await withApp("http://core.test", storeWith(CREDENTIALS), async (base) => {
        const res = await fetch(`${base}/work`);
        assert.equal(res.status, 409);
    }, "000000000000000000000000");
});

test("requireAi answers 500 without leaking anything when the store fails", async (t) => {
    t.mock.method(console, "error", () => {});
    const broken = { load: async () => { throw new Error("db down"); } };
    await withApp("http://core.test", broken, async (base) => {
        const res = await fetch(`${base}/work`);
        assert.equal(res.status, 500);
        assert.deepEqual(await res.json(), { error: "Internal server error." });
    });
});

// server.js can't be started in a test (it connects to MongoDB and listens),
// so pin the order: the AI check must run before chat saves anything.
test("server.js checks AI before chat does any work", () => {
    const source = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    assert.match(source, /app\.post\("\/chat",\s*auth,\s*requireAi\(ORION_BACKEND_URL, aiStore\)/);
});
