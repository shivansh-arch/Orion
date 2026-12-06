// Node and the Python core must use the same database: the page reads the
// core's sync progress straight from it (routes/github.js). The core uses the
// URI's database, or "orion" when it names none (orion-core/src/mentor/db.py);
// Mongoose alone would fall back to "test".
const DEFAULT_DB = "orion";

// Options for mongoose.connect(uri, options).
function mongoConnectOptions(uri) {
    const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/.exec(uri || "");
    return match && match[1] ? {} : { dbName: DEFAULT_DB };
}

module.exports = { DEFAULT_DB, mongoConnectOptions };
