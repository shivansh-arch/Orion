// Security headers for every response. In production Node also serves the web
// client, so this is where the page gets its Content-Security-Policy.
//
// The policy is the one in orion-frontend/index.html's meta tag (kept for the
// Vite dev server), minus the dev-only ws://localhost:5173, plus
// frame-ancestors, which a meta tag can't set: no site may put Orion in a
// frame (clickjacking). test/securityHeaders.test.js keeps the two in step.
const CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "connect-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src 'self' data:",
    "frame-ancestors 'none'",
].join("; ");

// 180 days. Only in production: browsers remember it, and localhost is plain HTTP.
const HSTS = "max-age=15552000";

function securityHeaders({ production }) {
    return (req, res, next) => {
        res.setHeader("Content-Security-Policy", CONTENT_SECURITY_POLICY);
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        // Express adds "X-Powered-By: Express" before any middleware runs.
        res.removeHeader("X-Powered-By");
        if (production) {
            res.setHeader("Strict-Transport-Security", HSTS);
        }
        next();
    };
}

module.exports = { CONTENT_SECURITY_POLICY, securityHeaders };
