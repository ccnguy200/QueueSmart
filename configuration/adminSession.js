// Server-side admin sessions.
// A random, unguessable token is issued when an administrator logs in (or registers),
// stored in memory, and delivered to the browser as an httpOnly cookie (plus returned
// in the login response for API clients). This replaces the old spoofable
// "x-admin-role: admin" header check.

const crypto = require('crypto');

// Sessions expire after 8 hours
const ADMIN_SESSION_TTL = 8 * 60 * 60 * 1000;

// token -> expiry timestamp (ms)
const adminSessions = new Map();

// Create a new admin session and return its token
function createAdminSession() {
    const token = crypto.randomUUID();
    adminSessions.set(token, Date.now() + ADMIN_SESSION_TTL);
    return token;
}

// Read the admin token from the cookie, or from an x-admin-token header (for API clients)
function tokenFromRequest(req) {
    const cookie = req.headers.cookie || '';
    const match = cookie.match(/(?:^|;\s*)qs_admin=([^;]+)/);
    if (match) {
        return decodeURIComponent(match[1]);
    }
    if (req.headers['x-admin-token']) {
        return String(req.headers['x-admin-token']);
    }
    return null;
}

// True if a token is a live admin session
function isAdminSession(token) {
    if (!token) {
        return false;
    }
    const expires = adminSessions.get(token);
    if (!expires) {
        return false;
    }
    if (Date.now() > expires) {
        adminSessions.delete(token);
        return false;
    }
    return true;
}

// Express middleware: allow the request only with a valid admin session
function requireAdmin(req, res, next) {
    if (isAdminSession(tokenFromRequest(req))) {
        return next();
    }
    return res.status(403).json({ success: false, message: "Admin access required." });
}

// Clear all sessions (used by tests)
function clearAdminSessions() {
    adminSessions.clear();
}

module.exports = {
    ADMIN_SESSION_TTL,
    adminSessions,
    createAdminSession,
    tokenFromRequest,
    isAdminSession,
    requireAdmin,
    clearAdminSessions
};
