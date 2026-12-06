const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

const { createMentorRouter } = require("../routes/mentor");
const { createAuth } = require("../middleware/auth");
const { SESSION_COOKIE } = require("../lib/session");

process.env.JWT_SECRET = "test-secret";
const CORE = "http://core.test";
const INTERNAL_KEY = "internal-test-key";
const USER = "6b05e38475144e2cb81a3563";
const SESSION = "a".repeat(32);
const LLM = { provider: "groq", model: "openai/gpt-oss-20b", apiKey: "gsk_live_secret_key_9876" };
const aiStore = { load: async (id) => (id === USER ? LLM : null) };
const token = jwt.sign({ id: USER, email: "x@orion.local", sv: 0 }, process.env.JWT_SECRET);
// No database here: the session-version lookup is stubbed (covered in authRoutes.test.js).
const auth = createAuth({ findUser: async () => ({ email: "x@orion.local", sessionVersion: 0 }) });

const coreCalls = [];
let coreReply;

async function fakeCore(url, options) {
    coreCalls.push({ url, headers: options.headers, body: JSON.parse(options.body) });
    if (coreReply instanceof Error) {
        throw coreReply;
    }
    return { status: coreReply.status, json: async () => coreReply.body };
}

let server;
let base;

test.before(async () => {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/mentor", createMentorRouter({ coreUrl: CORE, internalKey: INTERNAL_KEY, fetchImpl: fakeCore, auth, aiStore }));
    server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("mentor routes answer ai_off and never call the core when AI is off", async () => {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/mentor", createMentorRouter({ coreUrl: undefined, internalKey: INTERNAL_KEY, fetchImpl: fakeCore, auth, aiStore }));
    const offServer = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    const offBase = `http://127.0.0.1:${offServer.address().port}`;
    const callsBefore = coreCalls.length;
    try {
        for (const path of ["/mentor/sessions", `/mentor/sessions/${SESSION}/answer`, `/mentor/sessions/${SESSION}/revise`]) {
            const res = await fetch(`${offBase}${path}`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${token}` },
                body: JSON.stringify({ text: "an answer" }),
            });
            assert.equal(res.status, 503, path);
            assert.equal((await res.json()).code, "ai_off", path);
        }
        assert.equal(coreCalls.length, callsBefore);
    } finally {
        offServer.close();
    }
});

test.beforeEach(() => {
    coreCalls.length = 0;
    coreReply = { status: 200, body: { status: "asking", question: "What for?" } };
});

function post(path, body = {}, { auth = true } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (auth) headers.Cookie = `${SESSION_COOKIE}=${token}`;
    return fetch(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

const PATHS = ["/mentor/sessions", `/mentor/sessions/${SESSION}/answer`, `/mentor/sessions/${SESSION}/revise`];

test("every mentor route requires a login", async () => {
    for (const path of PATHS) {
        assert.equal((await post(path, { text: "x" }, { auth: false })).status, 401, path);
    }
    assert.equal(coreCalls.length, 0);
});

test("start sends the logged-in user's id to the core with the internal key", async () => {
    const res = await post("/mentor/sessions", { userId: "someone-else" });

    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: "asking", question: "What for?" });
    assert.equal(coreCalls[0].url, `${CORE}/mentor/sessions`);
    assert.equal(coreCalls[0].headers["X-Orion-Internal-Key"], INTERNAL_KEY);
    assert.deepEqual(coreCalls[0].body, { userId: USER, llm: LLM });
});

test("answer and revise forward the session, the JWT's user id and the text only", async () => {
    for (const step of ["answer", "revise"]) {
        coreCalls.length = 0;
        const res = await post(`/mentor/sessions/${SESSION}/${step}`, { text: "two weekends", userId: "someone-else", extra: 1 });
        assert.equal(res.status, 200, step);
        assert.equal(coreCalls[0].url, `${CORE}/mentor/sessions/${SESSION}/${step}`);
        assert.deepEqual(coreCalls[0].body, { userId: USER, text: "two weekends", llm: LLM });
    }
});

test("missing, empty or too-long text is refused before reaching the core", async () => {
    const cases = [[{}, 400], [{ text: "   " }, 400], [{ text: 42 }, 400], [{ text: "x".repeat(2001) }, 413]];
    for (const [body, status] of cases) {
        const res = await post(`/mentor/sessions/${SESSION}/answer`, body);
        assert.equal(res.status, status, JSON.stringify(body).slice(0, 30));
    }
    assert.equal(coreCalls.length, 0);
});

test("a malformed session id is 404 without reaching the core", async () => {
    const res = await post("/mentor/sessions/..%2Fsync/answer", { text: "x" });
    assert.equal(res.status, 404);
    assert.equal(coreCalls.length, 0);
});

test("the core's 404, 409, 424 and 503 errors are passed through", async () => {
    for (const status of [404, 409, 424, 503]) {
        coreReply = { status, body: { error: `core said ${status}` } };
        const res = await post(`/mentor/sessions/${SESSION}/answer`, { text: "x" });
        assert.equal(res.status, status);
        assert.deepEqual(await res.json(), { error: `core said ${status}` });
    }
});

test("other core failures are 502 and never echo the core's body", async () => {
    for (const status of [422, 500]) {
        coreReply = { status, body: { detail: [{ input: "secret answer text" }] } };
        const res = await post(`/mentor/sessions/${SESSION}/answer`, { text: "secret answer text" });
        assert.equal(res.status, 502);
        assert.ok(!(await res.text()).includes("secret answer text"));
    }
});

test("a core that times out is 504", async () => {
    coreReply = Object.assign(new Error("timed out"), { name: "TimeoutError" });
    const res = await post(`/mentor/sessions/${SESSION}/answer`, { text: "x" });
    assert.equal(res.status, 504);
});

test("answer text never reaches the logs", async () => {
    const logged = [];
    const original = { log: console.log, error: console.error };
    console.log = (...args) => logged.push(args.join(" "));
    console.error = (...args) => logged.push(args.join(" "));
    try {
        coreReply = { status: 500, body: {} };
        await post(`/mentor/sessions/${SESSION}/answer`, { text: "my private plans" });
        coreReply = new Error("my private plans");
        await post(`/mentor/sessions/${SESSION}/revise`, { text: "my private plans" });
    } finally {
        Object.assign(console, original);
    }
    assert.ok(logged.length > 0);
    assert.ok(logged.every((line) => !line.includes("my private plans")), logged.join("\n"));
});

test("a user without an AI key gets 409 no_ai_key and the core is never called", async () => {
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    const noKeys = { load: async () => null };
    app.use("/mentor", createMentorRouter({ coreUrl: CORE, internalKey: INTERNAL_KEY, fetchImpl: fakeCore, auth, aiStore: noKeys }));
    const keyless = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    try {
        const res = await fetch(`http://127.0.0.1:${keyless.address().port}/mentor/sessions`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Cookie: `${SESSION_COOKIE}=${token}` },
            body: "{}",
        });
        assert.equal(res.status, 409);
        assert.equal((await res.json()).code, "no_ai_key");
        assert.equal(coreCalls.length, 0);
    } finally {
        keyless.close();
    }
});
