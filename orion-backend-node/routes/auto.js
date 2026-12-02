const express = require("express");
const bcrypt = require("bcrypt");

const auth = require("../middleware/auth");
const LoginIdentity = require("../model/LoginIdentity");
const User = require("../model/User");
const { clearSessionCookie, setSessionCookie, signSession } = require("../lib/session");

const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// bcrypt ignores everything after 72 bytes, so longer passwords would silently match on their prefix.
const MAX_PASSWORD_BYTES = 72;

function readCredentials(body) {
    const { email, password } = body || {};
    // Strings only: an object like {"$ne": null} would be run as a MongoDB query operator.
    if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
        return null;
    }
    return { email: email.trim().toLowerCase(), password };
}

function passwordProblem(password) {
    if (password.length < 8) return "Password must be at least 8 characters.";
    if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) return "Password must be at most 72 bytes.";
    if (!/[A-Z]/.test(password)) return "Password must include an uppercase letter.";
    if (!/[0-9]/.test(password)) return "Password must include a number.";
    if (!/[^A-Za-z0-9]/.test(password)) return "Password must include a symbol.";
    return null;
}


// POST /signup
router.post("/signup", async (req, res) => {
    try {
        const credentials = readCredentials(req.body);

        if (!credentials) {
            return res.status(400).json({
                error: "Email and password are required.",
            });
        }

        const { email, password } = credentials;

        if (!EMAIL_PATTERN.test(email)) {
            return res.status(400).json({
                error: "Please enter a valid email address.",
            });
        }

        const problem = passwordProblem(password);
        if (problem) {
            return res.status(400).json({ error: problem });
        }

        const existingUser = await User.findOne({ email });

        if (existingUser) {
            return res.status(400).json({
                error: "User already exists.",
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const user = await User.create({
            email,
            password: hashedPassword,
        });

        // Signing up also logs you in; the token only ever travels in the httpOnly cookie.
        setSessionCookie(res, signSession(user, process.env.JWT_SECRET));
        res.status(201).json({
            message: "User created successfully.",
            user: { id: user._id.toString(), email: user.email },
        });

    } catch (err) {
        console.error(err);

        res.status(500).json({
            error: "Internal server error.",
        });
    }
});


// POST /login
router.post("/login", async (req, res) => {
    try {
        const credentials = readCredentials(req.body);

        if (!credentials) {
            return res.status(400).json({
                error: "Email and password are required.",
            });
        }

        const { email, password } = credentials;

        const user = await User.findOne({ email });

        // Accounts made with Google or GitHub have no password: same answer as a wrong one.
        if (!user || !user.password) {
            return res.status(401).json({
                error: "Invalid email or password.",
            });
        }

        const validPassword = await bcrypt.compare(
            password,
            user.password
        );

        if (!validPassword) {
            return res.status(401).json({
                error: "Invalid email or password.",
            });
        }

        setSessionCookie(res, signSession(user, process.env.JWT_SECRET));
        res.json({
            message: "Login successful.",
            user: { id: user._id.toString(), email: user.email },
        });

    } catch (err) {
        console.error(err);

        res.status(500).json({
            error: "Internal server error.",
        });
    }
});

// GET /me: who the session cookie belongs to (the page can't read the cookie)
// and which sign-in methods the account has, for Settings.
router.get("/me", auth, async (req, res) => {
    try {
        const [user, identities] = await Promise.all([
            User.findById(req.user.id).select("password").lean(),
            LoginIdentity.find({ userId: req.user.id }).select("provider").lean(),
        ]);
        res.json({
            id: req.user.id,
            email: req.user.email,
            hasPassword: Boolean(user && user.password),
            identities: identities.map((identity) => identity.provider).sort(),
        });
    } catch (err) {
        console.error(`me failed user=${req.user.id} reason=${err.name}`);
        res.status(500).json({ error: "Internal server error." });
    }
});

// POST /logout: bumping sessionVersion revokes every copy of the token, not just this cookie.
router.post("/logout", auth, async (req, res) => {
    try {
        await User.updateOne({ _id: req.user.id }, { $inc: { sessionVersion: 1 } });
        clearSessionCookie(res);
        res.json({ ok: true });
    } catch (err) {
        console.error(`logout failed user=${req.user.id} reason=${err.name}`);
        res.status(500).json({ error: "Internal server error." });
    }
});

module.exports = router;