// Authentication Module
// For registering and logging in users and administrators.

const express = require('express');
// For encrypting passwords
const bcrypt = require('bcryptjs');
const { UserCredentials, UserProfile } = require('../tables');
const { createAdminSession, ADMIN_SESSION_TTL } = require('../configuration/adminSession');
const { checkCard } = require('./cardCheck');
const router = express.Router();

// Shown when the email does not look like name@place.com
const EMAIL_MESSAGE = "Please enter a valid email, like name@uh.edu.";

async function resetUsers() {
    await UserProfile.destroy({where: {}, truncate: true});
    await UserCredentials.destroy({where: {}, truncate: true});
}

// Returns true if the text looks like an email: one @, a dot in the part after it, and no spaces
function isValidEmail(text) {
    const at = text.indexOf("@");
    if (at < 1 || at !== text.lastIndexOf("@") || text.indexOf(" ") !== -1) {
        return false;
    }
    const domain = text.substring(at + 1);
    const dot = domain.lastIndexOf(".");
    return dot > 0 && dot < domain.length - 1;
}

async function checkLogin(req, res) {
    const email = String(req.body.email || "").toLowerCase().trim();
    const password = String(req.body.password || '');

    const user = await UserCredentials.findOne({where: {email}});
    if(!user) {
        return res.status(401).json({success: false, error: "Incorrect Login"});
    }

    const ok = await bcrypt.compare(password, user.password);
    
    if (!ok) {
        return res.status(401).json({success: false, error: "Incorrect Login"});
    }

    // Administrators get a real, server-issued session (httpOnly cookie + token)
    if (user.role === 'admin') {
        const token = createAdminSession();
        res.cookie('qs_admin', token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: ADMIN_SESSION_TTL });
        return res.json({ success: true, role: user.role, token: token });
    }

    res.json({success: true, role: user.role})
}

async function checkRegister(req, res) {
    const email = String(req.body.first || "").toLowerCase().trim();
    const password = String(req.body.second || "");
    const role = req.body.role;


    if (!email || !password || !role) {
        return res.status(400).json({ success: false, error: "Missing required fields!" });
    }

    if (role !== "user" && role !== "admin") {
        return res.status(400).json({ success: false, error: "Role must be 'user' or 'admin'." });
    }

    if (email.length > 100) {
        return res.status(400).json({ success: false, error: "Username must be 100 characters or less." });
    }

    if (!isValidEmail(email)) {
        return res.status(400).json({ success: false, error: EMAIL_MESSAGE });
    }

    if (password.length < 8 || password.length > 15) {
        return res.status(400).json({ success: false, error: "Password must be between 8 and 15 characters." });
    }

    const existing = await UserCredentials.findOne({where: {email}});
    
    if (existing) {
        return res.status(409).json({success: false, error: "That email is already registered with an account!"})
    }

    if(role === "admin"){
        const cardNumber = String(req.body.cardNumber || "").trim();
        const cardExpiry = String(req.body.cardExpiry || "").trim();
        const cardCVV = String(req.body.cardCVV || "").trim();

        if(!cardNumber || !cardExpiry || !cardCVV){
            return res.status(400).json({success: false, error: "Admins must provide credit card information!"});
        }

        // 16-digit number, MM/YY expiry that has not passed, 3-digit CVV (same rules as joining a queue)
        const cardError = checkCard(cardNumber, cardExpiry, cardCVV);
        if(cardError !== ""){
            return res.status(400).json({success: false, error: cardError});
        }
    }

    const hashed = await bcrypt.hash(password, 10);
    let user;
    try {
        user = await UserCredentials.create({email, password: hashed, role});
    } catch (err) {
        // the table checks the email more strictly (for example it needs an ending like .com)
        if (err.name === "SequelizeValidationError") {
            return res.status(400).json({ success: false, error: EMAIL_MESSAGE });
        }
        throw err;
    }

    // Create this user's profile in the UserProfile table
    const fullName = String(req.body.fullName || "").trim() || email.split("@")[0];
    await UserProfile.create({
        userId: user.id,
        fullName: fullName,
        email: email,
        contactInfo: String(req.body.contactInfo || "").trim(),
        preferences: String(req.body.preferences || "").trim()
    });

    // Registering as an admin establishes an admin session immediately
    if (role === 'admin') {
        const token = createAdminSession();
        res.cookie('qs_admin', token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: ADMIN_SESSION_TTL });
        return res.json({ success: true, role: role, token: token });
    }

    res.json({success: true, role});
    
}

// route: get a user's profile by email
router.get('/profile', async function (req, res) {
    const email = String(req.query.email || "").toLowerCase().trim();

    if (!email) {
        return res.status(400).json({ success: false, error: "Email is required." });
    }

    try {
        const user = await UserCredentials.findOne({ where: { email } });
        if (!user) {
            return res.status(404).json({ success: false, error: "User not found." });
        }

        const profile = await UserProfile.findOne({ where: { userId: user.id } });
        // role: the pages use it to check that a user or admin is on the right pages (guard.js)
        return res.json({ success: true, profile: profile, role: user.role });
    } catch (err) {
        return res.status(500).json({ success: false, error: "Database error" });
    }
});

router.post('/login', (req, res, next) => checkLogin(req, res).catch(next));
router.post('/register', (req, res, next) => checkRegister(req, res).catch(next));

module.exports = { router, resetUsers };