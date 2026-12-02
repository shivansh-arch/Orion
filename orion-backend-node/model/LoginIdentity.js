const mongoose = require("mongoose");

// A Google or GitHub account that can sign in to an Orion user.
// Matched on the provider's stable id (`subject`), never on email, which can change.
const loginIdentitySchema = new mongoose.Schema(
    {
        provider: {
            type: String,
            enum: ["google", "github"],
            required: true,
        },
        // Google's `sub`, or GitHub's numeric user id as a string.
        subject: {
            type: String,
            required: true,
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        // The provider's verified email when it was linked; informational only.
        email: String,
    },
    { timestamps: true },
);

loginIdentitySchema.index({ provider: 1, subject: 1 }, { unique: true });
// At most one Google and one GitHub per Orion user; linking another replaces it.
loginIdentitySchema.index({ userId: 1, provider: 1 }, { unique: true });

module.exports = mongoose.model("LoginIdentity", loginIdentitySchema, "login_identities");
