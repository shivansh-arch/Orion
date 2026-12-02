const jwt = require("jsonwebtoken");

const User = require("../model/User");
const { SESSION_COOKIE } = require("../lib/session");

const findUserById = (id) => User.findById(id).select("email sessionVersion").lean();

// Only the httpOnly session cookie is accepted. Any failure is a 401, never a 500.
function createAuth({ findUser = findUserById } = {}) {
    return async function auth(req, res, next) {
        const token = req.cookies && req.cookies[SESSION_COOKIE];
        if (!token) {
            return res.status(401).json({ error: "Authentication required." });
        }

        let decoded;
        let user;
        try {
            decoded = jwt.verify(token, process.env.JWT_SECRET);
            user = await findUser(decoded.id);
        } catch {
            user = null;
        }

        // A logout bumps sessionVersion, so tokens issued before it stop working.
        // Accounts created before sessionVersion existed have no field: treat as 0.
        if (!user || (user.sessionVersion ?? 0) !== decoded.sv) {
            return res.status(401).json({ error: "Invalid or expired session." });
        }

        req.user = { id: decoded.id, email: user.email };
        next();
    };
}

module.exports = createAuth();
module.exports.createAuth = createAuth;
