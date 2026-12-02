const mongoose = require("mongoose");

const oauthStateSchema = new mongoose.Schema({
    state: {
        type: String,
        required: true,
        unique: true,
    },
    // connect: the mentor's GitHub connection (routes/github.js).
    // login / link: Google or GitHub sign-in (routes/signIn.js). Each callback
    // only consumes its own kind, so one flow can't use up the other's state.
    purpose: {
        type: String,
        enum: ["connect", "login", "link"],
        default: "connect",
    },
    // Sign-in only: which provider, and the PKCE verifier for the code exchange.
    provider: String,
    codeVerifier: String,
    // Nobody is logged in yet when signing in.
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required() {
            return this.purpose !== "login";
        },
    },
    // MongoDB's TTL sweep runs about once a minute, so the callback also checks this itself.
    expiresAt: {
        type: Date,
        required: true,
        expires: 0,
    },
});

module.exports = mongoose.model("OAuthState", oauthStateSchema, "oauth_states");
