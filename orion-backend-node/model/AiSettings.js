const mongoose = require("mongoose");

// One per user: their own AI provider, model and API key (lib/aiSettings.js).
// The key is stored only encrypted; keyLast4 lets Settings show which key is saved.
const aiSettingsSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true,
        },
        provider: { type: String, required: true },
        model: { type: String, required: true },
        keyCipher: { type: String, required: true },
        keyLast4: { type: String, required: true },
    },
    {
        timestamps: true,
    }
);

module.exports = mongoose.model("AiSettings", aiSettingsSchema);
