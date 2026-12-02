const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");

process.env.JWT_SECRET = "test-secret";

const authRoutes = require("../routes/auto");
const User = require("../model/User");
const { SESSION_COOKIE, sessionCookieOptions, signSession } = require("../lib/session");

// Its own database: node --test runs files in parallel and githubRoutes drops orion_test.
const TEST_DB = process.env.MONGO_TEST_AUTH_URI || "mongodb://127.0.0.1:27017/orion_test_auth";
const EMAIL = "alice@orion.local";
const PASSWORD = "Passw0rd!";

let server;
let base;

test.before(async () => {
    await mongoose.connect(TEST_DB);
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use("/auth", authRoutes);
    server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await User.init();
});

test.after(async () => {
    server.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

function call(method, path, { body, cookie, headers = {} } = {}) {
    const all = { ...headers };
    if (body) all["Content-Type"] = "application/json";
    if (cookie) all.Cookie = cookie;
    return fetch(`${base}${path}`, { method, headers: all, body: body ? JSON.stringify(body) : undefined });
}

function sessionCookie(res) {
    const line = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    return line ? line.split(";")[0] : null;
}

async function signupAndCookie() {
    const res = await call("POST", "/auth/signup", { body: { email: EMAIL, password: PASSWORD } });
    return sessionCookie(res);
}

const cookieFor = (claims, secret = process.env.JWT_SECRET) => `${SESSION_COOKIE}=${jwt.sign(claims, secret)}`;

test("signup sets an httpOnly session cookie and returns no token", async () => {
    const res = await call("POST", "/auth/signup", { body: { email: EMAIL, password: PASSWORD } });
    assert.equal(res.status, 201);

    const line = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    assert.ok(line, "a session cookie is set");
    for (const flag of ["HttpOnly", "SameSite=Lax", "Path=/", "Max-Age=604800"]) {
        assert.ok(line.includes(flag), `${flag} in ${line}`);
    }
    assert.ok(!line.includes("Secure"), "no Secure flag on http localhost");

    const body = await res.json();
    assert.equal(body.user.email, EMAIL);
    assert.ok(!("token" in body));
});

test("login sets the cookie and /auth/me returns the user", async () => {
    await signupAndCookie();
    const res = await call("POST", "/auth/login", { body: { email: EMAIL, password: PASSWORD } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(!("token" in body));

    const me = await call("GET", "/auth/me", { cookie: sessionCookie(res) });
    assert.equal(me.status, 200);
    const user = await me.json();
    assert.equal(user.email, EMAIL);
    assert.equal(user.id, body.user.id);
    assert.equal(user.hasPassword, true);
    assert.deepEqual(user.identities, []);
});

test("password login on an account without a password is 401, never 500", async () => {
    await User.create({ email: EMAIL });
    const res = await call("POST", "/auth/login", { body: { email: EMAIL, password: PASSWORD } });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "Invalid email or password." });
    assert.equal(sessionCookie(res), null);
});

test("wrong password is 401 Invalid email or password and sets no cookie", async () => {
    await signupAndCookie();
    const res = await call("POST", "/auth/login", { body: { email: EMAIL, password: "Wrong-pass1" } });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: "Invalid email or password." });
    assert.equal(sessionCookie(res), null);
});

test("logout revokes every copy of the token", async () => {
    const saved = await signupAndCookie();

    const res = await call("POST", "/auth/logout", { cookie: saved });
    assert.equal(res.status, 200);
    const cleared = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    assert.ok(cleared && /Expires=Thu, 01 Jan 1970/.test(cleared), cleared);

    assert.equal((await call("GET", "/auth/me", { cookie: saved })).status, 401);
});

test("a bearer header alone is refused", async () => {
    const saved = await signupAndCookie();
    const token = saved.split("=")[1];
    const res = await call("GET", "/auth/me", { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 401);
});

test("a stale sv is refused", async () => {
    await signupAndCookie();
    const user = await User.findOne({ email: EMAIL });
    const old = cookieFor({ id: user._id.toString(), email: EMAIL, sv: 0 });
    await User.updateOne({ _id: user._id }, { sessionVersion: 1 });
    assert.equal((await call("GET", "/auth/me", { cookie: old })).status, 401);
});

test("bad cookies are 401, never 500", async () => {
    await signupAndCookie();
    const user = await User.findOne({ email: EMAIL });
    const gone = new mongoose.Types.ObjectId().toString();
    const cases = {
        garbage: `${SESSION_COOKIE}=not.a.jwt`,
        wrongSecret: cookieFor({ id: user._id.toString(), email: EMAIL, sv: 0 }, "other-secret"),
        badId: cookieFor({ id: "not-an-id", email: EMAIL, sv: 0 }),
        deletedUser: cookieFor({ id: gone, email: EMAIL, sv: 0 }),
        noSv: cookieFor({ id: user._id.toString(), email: EMAIL }),
    };
    for (const [name, cookie] of Object.entries(cases)) {
        const res = await call("GET", "/auth/me", { cookie });
        assert.equal(res.status, 401, name);
    }
});

test("an account created before sessionVersion existed can still log in and log out", async () => {
    await signupAndCookie();
    // Older accounts in the database have no sessionVersion field at all.
    await User.collection.updateOne({ email: EMAIL }, { $unset: { sessionVersion: "" } });

    const login = await call("POST", "/auth/login", { body: { email: EMAIL, password: PASSWORD } });
    const cookie = sessionCookie(login);
    assert.equal((await call("GET", "/auth/me", { cookie })).status, 200);

    assert.equal((await call("POST", "/auth/logout", { cookie })).status, 200);
    assert.equal((await call("GET", "/auth/me", { cookie })).status, 401);
});

test("sessionCookieOptions sets Secure only in production", () => {
    assert.equal(sessionCookieOptions({ NODE_ENV: "production" }).secure, true);
    assert.equal(sessionCookieOptions({}).secure, false);
    assert.equal(sessionCookieOptions({}).maxAge, 7 * 24 * 60 * 60 * 1000);
});

test("signSession puts id, email and sv in the token", () => {
    const token = signSession({ _id: "abc", email: EMAIL, sessionVersion: 3 }, "s");
    const claims = jwt.verify(token, "s");
    assert.equal(claims.id, "abc");
    assert.equal(claims.email, EMAIL);
    assert.equal(claims.sv, 3);
});
