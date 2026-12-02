const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
    {
        email: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            lowercase: true,
        },
        // Missing for accounts made with Google or GitHub sign-in (model/LoginIdentity.js).
        password: {
            type: String,
        },
        // Bumped on logout; session tokens carry it as `sv`.
        sessionVersion: {
            type: Number,
            default: 0,
        },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("User", userSchema);