require("dotenv").config();

const path = require("node:path");
const express = require("express");
const cookieParser = require("cookie-parser");
const mongoose = require("mongoose");
const { rateLimit } = require("express-rate-limit");

const auth = require("./middleware/auth");
const { requireAi } = require("./lib/aiSwitch");
const { securityHeaders } = require("./lib/securityHeaders");
const { serveWebClient } = require("./lib/webClient");
const authRoutes = require("./routes/auto");
const { createGithubRouter } = require("./routes/github");
const { createMentorRouter } = require("./routes/mentor");
const { createAiSettingsRouter } = require("./routes/aiSettings");
const { createAiStore } = require("./lib/aiSettings");
const { mongoConnectOptions } = require("./lib/mongoOptions");
const { createSignInRouter } = require("./routes/signIn");
const { githubConfig } = require("./lib/githubOAuth");
const { signInConfig } = require("./lib/signInProviders");

const Conversation=require("./model/Conversation");
const Message=require("./model/Message");

const app = express();
const PORT = process.env.PORT || 5000;
const production = process.env.NODE_ENV === "production";

// On Render every request comes through one proxy hop. Trusting exactly that
// hop makes req.ip the visitor's address, so rate limits count per visitor.
if (production) {
    app.set("trust proxy", 1);
}

// ---------- Middleware ----------
app.use(securityHeaders({ production }));
// The session lives in an httpOnly cookie (lib/session.js).
app.use(cookieParser());
app.use(express.json());
// No CORS: the browser reaches Node through the Vite proxy in development
// and on the same domain in production, so no other origin needs access.

// ---------- Environment Checks ----------
if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET environment variable is missing.");
}

if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI environment variable is missing.");
}

// The Python core does all AI work. Unset means AI is off: chat, GitHub sync
// and the mentor answer "ai_off" (lib/aiSwitch.js). No localhost fallback.
const ORION_BACKEND_URL = process.env.ORION_BACKEND_URL;

if (!ORION_BACKEND_URL) {
    console.log("AI is off: ORION_BACKEND_URL is not set.");
} else if (!process.env.ORION_INTERNAL_KEY) {
    throw new Error("ORION_INTERNAL_KEY environment variable is missing.");
} else if (!process.env.AI_KEY_SECRET) {
    throw new Error("AI_KEY_SECRET environment variable is missing.");
}

// Users' own AI keys, encrypted with AI_KEY_SECRET (lib/aiSettings.js).
const aiStore = createAiStore({ secret: process.env.AI_KEY_SECRET });

// ---------- MongoDB ----------
mongoose
    .connect(process.env.MONGO_URI, mongoConnectOptions(process.env.MONGO_URI))
    .then(() => {
        console.log(`✅ Connected to MongoDB db=${mongoose.connection.name}`);
    })
    .catch((err) => {
        console.error("❌ MongoDB Connection Error:", err);
        process.exit(1);
    });

// ---------- Rate Limits ----------
const FIFTEEN_MINUTES = 15 * 60 * 1000;

function limiter(options) {
    return rateLimit({
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: { error: "Too many requests. Please wait and try again." },
        ...options,
    });
}

// Only failed logins count, so a busy shared IP can still sign in normally.
const loginLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10, skipSuccessfulRequests: true });
const signupLimiter = limiter({ windowMs: FIFTEEN_MINUTES, limit: 10 });
// Keyed by user, not IP: every chat message costs LLM and search calls.
const chatLimiter = limiter({ windowMs: 60 * 1000, limit: 20, keyGenerator: (req) => req.user.id });

// ---------- Routes ----------
app.use("/auth/login", loginLimiter);
app.use("/auth/signup", signupLimiter);

// Google / GitHub sign-in. A provider is on only when its id and secret are set.
const signIn = signInConfig(process.env);
console.log(`Sign-in providers: ${Object.keys(signIn.providers).join(", ") || "none"}.`);
app.use("/auth", createSignInRouter({
    config: signIn,
    // Start and callback together: about 10 sign-ins per 15 minutes per IP.
    startLimiter: limiter({ windowMs: FIFTEEN_MINUTES, limit: 20 }),
}));
app.use("/auth", authRoutes);

// Starts without GitHub settings; the /github routes then answer 503.
const github = githubConfig(process.env);
if (!github) {
    console.log("GitHub is not configured: /github routes are disabled.");
}
app.use("/github/connect", limiter({ windowMs: FIFTEEN_MINUTES, limit: 10 }));
app.use("/github", createGithubRouter({
    config: github,
    coreUrl: ORION_BACKEND_URL,
    internalKey: process.env.ORION_INTERNAL_KEY,
    aiStore,
    // A full sync costs ~140 GitHub requests and an LLM call: 3 per 15 minutes per user.
    syncLimiter: limiter({ windowMs: FIFTEEN_MINUTES, limit: 3, keyGenerator: (req) => req.user.id }),
}));

// Settings → AI model. Each save tests the key with two tiny calls on it.
app.use("/settings/ai", createAiSettingsRouter({
    coreUrl: ORION_BACKEND_URL,
    internalKey: process.env.ORION_INTERNAL_KEY,
    store: aiStore,
    limiter: limiter({ windowMs: FIFTEEN_MINUTES, limit: 10, keyGenerator: (req) => req.user.id }),
}));

// Every mentor step is an LLM call: 20 per minute per user, like chat.
app.use("/mentor", createMentorRouter({
    coreUrl: ORION_BACKEND_URL,
    internalKey: process.env.ORION_INTERNAL_KEY,
    aiStore,
    limiter: limiter({ windowMs: 60 * 1000, limit: 20, keyGenerator: (req) => req.user.id }),
}));

// ---------- Protected Chat Route ----------
const MAX_MESSAGE_LENGTH = 2000;
const ORION_TIMEOUT_MS = 120000;

function extractAssistantContent(payload) {
    if (typeof payload === "string") {
        return payload;
    }

    if (!payload || typeof payload !== "object") {
        return "";
    }

    const candidateValues = [
        payload.reply,
        payload.message,
        payload.content,
        payload.text,
        payload.answer,
        payload.response,
        payload.data?.reply,
        payload.data?.message,
        payload.data?.content,
        payload.data?.text,
        payload.data?.answer,
        payload.data?.response,
    ];

    for (const value of candidateValues) {
        if (typeof value === "string" && value.trim()) {
            return value;
        }

        if (value && typeof value === "object") {
            const nestedValue = extractAssistantContent(value);
            if (nestedValue) {
                return nestedValue;
            }
        }
    }

    return "";
}

// ---------- Conversation Endpoints ----------
app.get("/conversations", auth, async (req, res) => {
    try {
        const conversations = await Conversation.find({ userId: req.user.id })
            .sort({ createdAt: -1 })
            .lean();
        res.json(conversations);
    } catch (err) {
        console.error("Error fetching conversations:", err);
        res.status(500).json({ error: "Internal server error." });
    }
});

app.get("/conversations/:id/messages", auth, async (req, res) => {
    try {
        const conversationId = req.params.id;

        if (!mongoose.Types.ObjectId.isValid(conversationId)) {
            return res.status(400).json({ error: "Invalid conversationId format." });
        }

        const conversation = await Conversation.findOne({
            _id: conversationId,
            userId: req.user.id,
        });

        if (!conversation) {
            return res.status(404).json({ error: "Conversation not found or access denied." });
        }

        const messages = await Message.find({ conversationId })
            .sort({ timestamp: 1 })
            .lean();

        res.json(messages);
    } catch (err) {
        console.error("Error fetching messages:", err);
        res.status(500).json({ error: "Internal server error." });
    }
});

app.delete("/conversations/:id", auth, async (req, res) => {
    try {
        const conversationId = req.params.id;

        if (!mongoose.Types.ObjectId.isValid(conversationId)) {
            return res.status(400).json({ error: "Invalid conversationId format." });
        }

        const conversation = await Conversation.findOne({
            _id: conversationId,
            userId: req.user.id,
        });

        if (!conversation) {
            return res.status(404).json({ error: "Conversation not found or access denied." });
        }

        await Message.deleteMany({ conversationId });
        await Conversation.deleteOne({ _id: conversationId });

        res.json({ message: "Conversation deleted." });
    } catch (err) {
        console.error("Error deleting conversation:", err);
        res.status(500).json({ error: "Internal server error." });
    }
});

app.post("/chat", auth, requireAi(ORION_BACKEND_URL, aiStore), chatLimiter, async (req, res) => {
    const startedAt = Date.now();
    try {
        if (!req.user || !req.user.id) {
            return res.status(401).json({
                error: "Unauthorized.",
                conversationId: null,
            });
        }

        const requestBody = req.body || {};
        const rawMessage = requestBody.message || requestBody.query;
        const incomingConversationId = requestBody.conversationId || requestBody.conversationID || requestBody.conversation_id;

        const userMessage = typeof rawMessage === "string" ? rawMessage.trim() : String(rawMessage || "").trim();

        if (!userMessage) {
            return res.status(400).json({
                error: "Message is required.",
                conversationId: null,
            });
        }

        if (userMessage.length > MAX_MESSAGE_LENGTH) {
            return res.status(413).json({
                error: "Message is too long.",
                conversationId: null,
            });
        }

        let currentConversationId = null;
        let currentConversation = null;

        if (incomingConversationId) {
            if (!mongoose.Types.ObjectId.isValid(incomingConversationId)) {
                return res.status(400).json({
                    error: "Invalid conversationId format.",
                    conversationId: null,
                });
            }

            currentConversation = await Conversation.findOne({
                _id: incomingConversationId,
                userId: req.user.id,
            });

            if (!currentConversation) {
                return res.status(404).json({
                    error: "Conversation not found or access denied.",
                    conversationId: null,
                });
            }

            currentConversationId = currentConversation._id;
        } else {
            const title = userMessage.slice(0, 40) || "New chat";
            currentConversation = await Conversation.create({
                userId: req.user.id,
                title,
            });

            currentConversationId = currentConversation._id;
        }

        const savedUserMessage = await Message.create({
            conversationId: currentConversationId,
            role: "user",
            content: userMessage,
        });

        const history = await Message.find({
            conversationId: currentConversationId,
            _id: { $ne: savedUserMessage._id },
        })
            .sort({ timestamp: -1 })
            .limit(20)
            .lean();
        const formattedHistory = history.reverse().map(({ role, content }) => ({ role, content }));

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), ORION_TIMEOUT_MS);

        let response;
        try {
            response = await fetch(`${ORION_BACKEND_URL}/agent/run`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Orion-Internal-Key": process.env.ORION_INTERNAL_KEY,
                },
                body: JSON.stringify({
                    query: userMessage,
                    conversationId: currentConversationId.toString(),
                    history: formattedHistory,
                    // The user's own provider, model and key, for this one reply.
                    llm: req.aiCredentials,
                }),
                signal: controller.signal,
            });
        } catch (fetchErr) {
            clearTimeout(timeoutId);
            console.error("Orion backend request failed:", fetchErr);
            return res.status(504).json({
                error: "Timed out or could not reach Orion backend.",
                conversationId: currentConversationId.toString(),
            });
        } finally {
            clearTimeout(timeoutId);
        }

        if (response.status === 424) {
            // The user's AI provider failed (bad key, unknown model, rate limit):
            // the core words it for the user, never echoing the key.
            const failure = await response.json();
            console.error(`chat provider failed user=${req.user.id} code=${failure.code}`);
            return res.status(424).json({
                error: failure.error,
                code: failure.code,
                conversationId: currentConversationId.toString(),
            });
        }

        if (!response.ok) {
            // Status only: FastAPI validation errors echo the request input, i.e. user text.
            console.error(`Orion backend error: status=${response.status} user=${req.user.id}`);
            return res.status(502).json({
                error: "Unable to reach Orion backend.",
                conversationId: currentConversationId.toString(),
            });
        }

        const data = await response.json();
        const assistantContent = extractAssistantContent(data);

        if (assistantContent) {
            await Message.create(
                [{
                    conversationId: currentConversationId,
                    role: "assistant",
                    content: assistantContent,
                }]
            );
        }

        // Never log message text: only facts that help debugging.
        console.log(
            `chat user=${req.user.id} conversation=${currentConversationId} ` +
            `chars=${userMessage.length} ms=${Date.now() - startedAt}`
        );

        res.json({
            ...data,
            conversationId: currentConversationId.toString(),
        });
    } catch (err) {
        if (err.name === "CastError") {
            return res.status(400).json({
                error: "Invalid conversationId format.",
                conversationId: null,
            });
        }

        if (err.name === "AbortError") {
            return res.status(504).json({
                error: "Timed out or could not reach Orion backend.",
                conversationId: null,
            });
        }

        console.error("Error communicating with Orion:", err);

        res.status(500).json({
            error: "Internal server error.",
            conversationId: null,
        });
    }
});

// ---------- Health Check ----------
// Render polls this; "/" is the web client in production.
app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

// ---------- Web Client ----------
// After every API route. In development Vite serves the pages instead.
if (production) {
    app.use(serveWebClient(path.join(__dirname, "..", "orion-frontend", "dist")));
}

// ---------- Server ----------
app.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});