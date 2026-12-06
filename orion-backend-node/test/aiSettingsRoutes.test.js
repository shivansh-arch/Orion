const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

const AiSettings = require("../model/AiSettings");
const { createAiStore } = require("../lib/aiSettings");
const { createAiSettingsRouter } = require("../routes/aiSettings");
const { createAuth } = require("../middleware/auth");
const { SESSION_COOKIE } = require("../lib/session");

process.env.JWT_SECRET = "test-secret";
const TEST_DB = process.env.MONGO_TEST_AI_ROUTES_URI || "mongodb://127.0.0.1:27017/orion_test_ai_routes";
const CORE = "http://core.test";
const INTERNAL_KEY = "internal-test-key";
const USER = new mongoose.Types.ObjectId().toString();
const KEY = "gsk_live_secret_key_9876";
const SETTINGS = { provider: "groq", model: "openai/gpt-oss-20b", apiKey: KEY };
const token = jwt.sign({ id: USER, email: "x@orion.local", sv: 0 }, process.env.JWT_SECRET);
const auth = createAuth({ findUser: async () => ({ email: "x@orion.local", sessionVersion: 0 }) });
const store = createAiStore({ secret: crypto.randomBytes(32).toString("base64") });

const coreCalls = [];
let coreReply;

async function fakeCore(url, options) {
    coreCalls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    if (coreReply instanceof Error) {
        throw coreReply;
    }
    return { status: coreReply.status, json: async () => coreReply.body };
}

async function listen(coreUrl) {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/settings/ai", createAiSettingsRouter({ coreUrl, internalKey: INTERNAL_KEY, store, fetchImpl: fakeCore, auth }));
    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    return { server, base: `http://127.0.0.1:${server.address().port}` };
}

let server;
let base;

test.before(async () => {
    await mongoose.connect(TEST_DB);
    ({ server, base } = await listen(CORE));
});

test.beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await AiSettings.init();
    coreCalls.length = 0;
    coreReply = { status: 200, body: { ok: true } };
});

test.after(async () => {
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

function call(method, body, { signedIn = true, at = base } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (signedIn) headers.Cookie = `${SESSION_COOKIE}=${token}`;
    return fetch(`${at}/settings/ai`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

test("PUT saves only after the check passes", async () => {
    const res = await call("PUT", SETTINGS);

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { configured: true, provider: "groq", model: "openai/gpt-oss-20b", keyLast4: "9876" });
    assert.equal(coreCalls.length, 1);
    assert.equal(coreCalls[0].url, `${CORE}/llm/check`);
    assert.equal(coreCalls[0].headers["X-Orion-Internal-Key"], INTERNAL_KEY);
    assert.deepEqual(coreCalls[0].body, { llm: SETTINGS });
    assert.deepEqual(await store.load(USER), SETTINGS);
});

test("PUT with a rejected key passes 424 through and saves nothing", async () => {
    const rejected = { error: "Your API key was rejected by Groq.", code: "bad_key" };
    coreReply = { status: 424, body: rejected };

    const res = await call("PUT", SETTINGS);

    assert.equal(res.status, 424);
    assert.deepEqual(await res.json(), rejected);
    assert.equal(await store.load(USER), null);
});

test("PUT with an invalid body never calls the core", async () => {
    for (const body of [{ ...SETTINGS, provider: "evil" }, { ...SETTINGS, model: "has space" }, { ...SETTINGS, apiKey: "" }, {}]) {
        const res = await call("PUT", body);
        assert.equal(res.status, 400);
        assert.equal(typeof (await res.json()).error, "string");
    }
    assert.equal(coreCalls.length, 0);
    assert.equal(await AiSettings.countDocuments(), 0);
});

test("PUT when the core is down or confused answers 502 and saves nothing", async () => {
    for (const reply of [new TypeError("fetch failed"), { status: 500, body: {} }, { status: 401, body: { detail: "Unauthorized." } }]) {
        coreReply = reply;
        const res = await call("PUT", SETTINGS);
        assert.equal(res.status, 502);
        assert.deepEqual(await res.json(), { error: "Orion couldn't test your key right now. Please try again." });
    }
    assert.equal(await store.load(USER), null);
});

test("PUT without a Python core answers ai_off and never calls it", async () => {
    const off = await listen(undefined);
    try {
        const res = await call("PUT", SETTINGS, { at: off.base });
        assert.equal(res.status, 503);
        assert.equal((await res.json()).code, "ai_off");
        assert.equal(coreCalls.length, 0);
    } finally {
        off.server.close();
    }
});

test("responses and logs never contain the key", async (t) => {
    const logged = [];
    t.mock.method(console, "error", (...args) => logged.push(args.join(" ")));
    t.mock.method(console, "log", (...args) => logged.push(args.join(" ")));

    const texts = [];
    for (const reply of [{ status: 200, body: { ok: true } }, { status: 424, body: { error: "x", code: "bad_key" } }, { status: 500, body: {} }, new TypeError("fetch failed")]) {
        coreReply = reply;
        texts.push(await (await call("PUT", SETTINGS)).text());
    }
    texts.push(await (await call("GET")).text());

    for (const text of [...texts, ...logged]) {
        assert.ok(!text.includes(KEY), text);
    }
    assert.ok(logged.some((line) => line.includes(`user=${USER}`)), "failures are logged with the user id");
});

test("GET shows keyLast4 only, and configured false before saving", async () => {
    assert.deepEqual(await (await call("GET")).json(), { configured: false });
    await call("PUT", SETTINGS);
    assert.deepEqual(await (await call("GET")).json(), { configured: true, provider: "groq", model: "openai/gpt-oss-20b", keyLast4: "9876" });
});

test("DELETE removes the settings", async () => {
    await call("PUT", SETTINGS);
    const res = await call("DELETE");

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { configured: false });
    assert.equal(await store.load(USER), null);
});

test("all routes need a session", async () => {
    for (const method of ["GET", "PUT", "DELETE"]) {
        const res = await call(method, method === "PUT" ? SETTINGS : undefined, { signedIn: false });
        assert.equal(res.status, 401, method);
    }
    assert.equal(coreCalls.length, 0);
});

test("a core still waking up past the limit gets the waking-up message", async () => {
    const { WAKING_MESSAGE, CORE_WAKE_TIMEOUT_MS } = require("../lib/aiSwitch");
    assert.equal(CORE_WAKE_TIMEOUT_MS, 90000);
    coreReply = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const res = await fetch(`${base}/settings/ai`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${token}` },
        body: JSON.stringify(SETTINGS),
    });
    assert.equal(res.status, 504);
    assert.deepEqual(await res.json(), { error: WAKING_MESSAGE, code: "ai_waking" });
    assert.equal(await AiSettings.countDocuments({}), 0);
});
