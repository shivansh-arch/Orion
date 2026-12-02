const jwt = require("jsonwebtoken");

const SESSION_COOKIE = "orion_session";
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// HttpOnly: page scripts can't read it. SameSite=Lax: other sites can't send it
// with their requests. Secure only in production: http://localhost can't set it.
function sessionCookieOptions(env = process.env) {
    return {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: SESSION_MAX_AGE_MS,
        secure: env.NODE_ENV === "production",
    };
}

// `sv` must match the user's sessionVersion; logout bumps it to revoke every copy.
function signSession(user, secret) {
    return jwt.sign(
        { id: user._id.toString(), email: user.email, sv: user.sessionVersion || 0 },
        secret,
        { expiresIn: "7d" },
    );
}

function setSessionCookie(res, token) {
    res.cookie(SESSION_COOKIE, token, sessionCookieOptions());
}

function clearSessionCookie(res) {
    const { maxAge, ...options } = sessionCookieOptions();
    res.clearCookie(SESSION_COOKIE, options);
}

module.exports = {
    SESSION_COOKIE,
    SESSION_MAX_AGE_MS,
    sessionCookieOptions,
    signSession,
    setSessionCookie,
    clearSessionCookie,
};
