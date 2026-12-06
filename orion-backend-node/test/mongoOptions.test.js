const test = require("node:test");
const assert = require("node:assert/strict");

const { DEFAULT_DB, mongoConnectOptions } = require("../lib/mongoOptions");

// The Python core uses the URI's database, or "orion" when it names none
// (src/mentor/db.py). Node must land in the same one, or the page never sees
// a sync the core wrote.
test("a URI without a database name uses orion, like the Python core", () => {
    assert.equal(DEFAULT_DB, "orion");
    for (const uri of [
        "mongodb+srv://user:pw@cluster0.example.mongodb.net/?retryWrites=true&w=majority",
        "mongodb+srv://user:pw@cluster0.example.mongodb.net/?compressors=zlib",
        "mongodb+srv://user:pw@cluster0.example.mongodb.net",
        "mongodb://127.0.0.1:27017",
        "mongodb://127.0.0.1:27017/",
    ]) {
        assert.deepEqual(mongoConnectOptions(uri), { dbName: "orion" }, uri);
    }
});

test("a database named in the URI is kept", () => {
    for (const [uri, name] of [
        ["mongodb+srv://user:pw@cluster0.example.mongodb.net/orion?retryWrites=true", "orion"],
        ["mongodb://127.0.0.1:27017/orion", "orion"],
        ["mongodb://h1:27017,h2:27017/other?replicaSet=rs0", "other"],
    ]) {
        assert.deepEqual(mongoConnectOptions(uri), {}, `${name}: ${uri}`);
    }
});
