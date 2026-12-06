const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const AiSettings = require("../model/AiSettings");
const { AI_PROVIDERS, createAiStore, validateAiSettings } = require("../lib/aiSettings");

const TEST_DB = process.env.MONGO_TEST_AI_URI || "mongodb://127.0.0.1:27017/orion_test_ai_settings";
const SECRET = crypto.randomBytes(32).toString("base64");
const USER = new mongoose.Types.ObjectId().toString();
const KEY = "gsk_live_secret_key_9876";
const SETTINGS = { provider: "groq", model: "openai/gpt-oss-20b", apiKey: KEY };

test.before(async () => {
    await mongoose.connect(TEST_DB);
});

test.beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    await AiSettings.init();
});

test.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

test("save then load round-trips the key", async () => {
    const store = createAiStore({ secret: SECRET });
    const saved = await store.save(USER, { provider: " groq ", model: " openai/gpt-oss-20b ", apiKey: ` ${KEY} ` });

    assert.deepEqual(saved, { configured: true, provider: "groq", model: "openai/gpt-oss-20b", keyLast4: "9876" });
    assert.deepEqual(await store.load(USER), SETTINGS);
});

test("saving again replaces the user's settings", async () => {
    const store = createAiStore({ secret: SECRET });
    await store.save(USER, SETTINGS);
    await store.save(USER, { provider: "openrouter", model: "x/y", apiKey: "sk-or-new-key-0001" });

    assert.equal(await AiSettings.countDocuments(), 1);
    assert.deepEqual(await store.load(USER), { provider: "openrouter", model: "x/y", apiKey: "sk-or-new-key-0001" });
});

test("stored document holds only ciphertext", async () => {
    await createAiStore({ secret: SECRET }).save(USER, SETTINGS);

    const raw = await AiSettings.collection.findOne({});
    assert.ok(!JSON.stringify(raw).includes(KEY));
    assert.ok(raw.keyCipher.startsWith("v1."));
    assert.equal(raw.keyLast4, "9876");
});

test("describe never includes the key", async () => {
    const store = createAiStore({ secret: SECRET });
    assert.deepEqual(await store.describe(USER), { configured: false });

    await store.save(USER, SETTINGS);
    const described = await store.describe(USER);
    assert.deepEqual(described, { configured: true, provider: "groq", model: "openai/gpt-oss-20b", keyLast4: "9876" });
    assert.ok(!JSON.stringify(described).includes(KEY));
});

test("load returns null when there are no settings", async () => {
    assert.equal(await createAiStore({ secret: SECRET }).load(USER), null);
});

test("load returns null when the stored key can't be decrypted", async (t) => {
    await createAiStore({ secret: SECRET }).save(USER, SETTINGS);
    const logged = [];
    t.mock.method(console, "error", (...args) => logged.push(args.join(" ")));

    const otherSecret = crypto.randomBytes(32).toString("base64");
    assert.equal(await createAiStore({ secret: otherSecret }).load(USER), null);
    assert.deepEqual(logged, [`ai settings unreadable user=${USER}`]);
});

test("remove deletes the user's settings", async () => {
    const store = createAiStore({ secret: SECRET });
    await store.save(USER, SETTINGS);
    await store.remove(USER);

    assert.equal(await store.load(USER), null);
    assert.equal(await AiSettings.countDocuments(), 0);
});

test("validateAiSettings accepts good settings and names what is wrong", () => {
    assert.deepEqual(AI_PROVIDERS, ["groq", "openai", "openrouter"]);
    const cases = [
        [SETTINGS, null],
        [{ ...SETTINGS, provider: "openai" }, null],
        [{ ...SETTINGS, provider: "evil" }, "Pick Groq, OpenAI or OpenRouter."],
        [{ ...SETTINGS, provider: undefined }, "Pick Groq, OpenAI or OpenRouter."],
        [{ ...SETTINGS, model: "gpt 4" }, "Enter a model ID (no spaces)."],
        [{ ...SETTINGS, model: "" }, "Enter a model ID (no spaces)."],
        [{ ...SETTINGS, model: "m".repeat(201) }, "Enter a model ID (no spaces)."],
        [{ ...SETTINGS, model: 42 }, "Enter a model ID (no spaces)."],
        [{ ...SETTINGS, apiKey: "1234567" }, "Paste your API key (no spaces)."],
        [{ ...SETTINGS, apiKey: "gsk_has space_1234" }, "Paste your API key (no spaces)."],
        [{ ...SETTINGS, apiKey: "k".repeat(501) }, "Paste your API key (no spaces)."],
        [{ ...SETTINGS, apiKey: null }, "Paste your API key (no spaces)."],
    ];
    for (const [input, expected] of cases) {
        assert.equal(validateAiSettings(input), expected, JSON.stringify(input).slice(0, 80));
    }
    assert.equal(validateAiSettings({ ...SETTINGS, model: "  openai/gpt-oss-20b  " }), null, "surrounding spaces are trimmed");
});
