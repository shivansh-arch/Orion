const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");

const { createAiStore } = require("../lib/aiSettings");

// Its own file: Mongoose warns once per process, so another test's save
// would hide it. The deployed log showed "the `new` option ... is deprecated".
const TEST_DB = process.env.MONGO_TEST_AI_WARN_URI || "mongodb://127.0.0.1:27017/orion_test_ai_warnings";

test("saving AI settings raises no Mongoose deprecation warning", async () => {
    await mongoose.connect(TEST_DB);
    const warnings = [];
    const onWarning = (w) => warnings.push(String(w.message));
    process.on("warning", onWarning);
    try {
        const store = createAiStore({ secret: crypto.randomBytes(32).toString("base64") });
        const userId = new mongoose.Types.ObjectId().toString();
        const saved = await store.save(userId, { provider: "groq", model: "openai/gpt-oss-20b", apiKey: "gsk_test_key_1234" });
        assert.equal(saved.keyLast4, "1234");
        await new Promise((resolve) => setImmediate(resolve)); // warnings are emitted on the next tick
        assert.deepEqual(warnings.filter((m) => /mongoose/i.test(m)), []);
    } finally {
        process.off("warning", onWarning);
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
    }
});
