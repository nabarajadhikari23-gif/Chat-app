import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { mailerConfigured, sendVerificationEmail, sendLoginAlertEmail } from '../utils/mailer.js';
import { isAdminEmail } from '../utils/admin.js';
import {
  asString, isEmail, isStrongPassword, normalizeEmail, normalizeUsername, USERNAME_RE,
} from '../utils/validate.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// When a real mail service is configured, an unverified account cannot sign in.
// Without one (local development) the app stays usable and the link is shown instead.
export const verificationRequired = () => mailerConfigured;

const cookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production';
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd;
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax');
  return { httpOnly: true, secure, sameSite };
};

export const selfProfile = (user) => ({
  _id: user._id,
  name: user.name,
  username: user.username || '',
  email: user.email,
  emailVerified: !!user.emailVerified,
  avatar: user.avatar || '',
  bio: user.bio || '',
  phone: user.phone || '',
  phoneVerified: !!user.phoneVerified,
  settings: {
    theme: user.settings?.theme || 'system',
    notifications: user.settings?.notifications ?? true,
    showOnlineStatus: user.settings?.showOnlineStatus ?? true,
    readReceipts: user.settings?.readReceipts ?? true,
    language: user.settings?.language || 'en',
  },
  // Only tells the client whether to show the developer console link.
  // The server still re-checks ADMIN_EMAILS on every /api/admin request.
  isAdmin: isAdminEmail(user.email),
  createdAt: user.createdAt,
});

const issueSession = async (res, user, req, status = 200, extra = {}) => {
  const token = jwt.sign({ id: user._id, v: user.sessionVersion || 0 }, process.env.JWT_SECRET, {
    expiresIn: '7d',
  });
  res.cookie('token', token, { ...cookieOptions(), maxAge: WEEK_MS });

  const userAgent = (req.get('user-agent') || 'Unknown device').slice(0, 200);
  const ip = (req.ip || req.socket?.remoteAddress || '').slice(0, 60);
  await user.addSession(token, userAgent, ip);

  res.status(status).json({ user: selfProfile(user), ...extra });
};

// POST /api/auth/signup
export const signup = async (req, res) => {
  try {
    const name = asString(req.body.name).trim();
    const email = normalizeEmail(req.body.email);
    const password = asString(req.body.password);
    const confirmPassword = asString(req.body.confirmPassword);
    const username = req.body.username ? normalizeUsername(req.body.username) : '';

    if (!name || name.length > 50) {
      return res.status(400).json({ message: 'Please enter your name (up to 50 characters)' });
    }
    if (!isEmail(email)) return res.status(400).json({ message: 'Please enter a valid email address' });
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include a letter and a number',
      });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Passwords do not match' });
    }
    if (username && !USERNAME_RE.test(username)) {
      return res.status(400).json({
        message: 'Username must be 3-30 characters: letters, numbers, dots or underscores',
      });
    }

    const existing = await User.findOne({ email }).select('_id');
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }
    if (username) {
      const taken = await User.findOne({ username }).select('_id');
      if (taken) return res.status(409).json({ message: 'That username is already taken' });
    }

    const user = await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 12),
      username: username || undefined,
    });

    const verificationToken = user.generateEmailVerificationToken();
    await user.save();

    let delivery;
    try {
      delivery = await sendVerificationEmail(user, verificationToken);
    } catch (err) {
      console.error('Verification email failed:', err.message);
      delivery = { delivered: false };
    }

    if (verificationRequired()) {
      return res.status(201).json({
        user: null,
        verificationRequired: true,
        email: user.email,
        message: 'Account created. Check your email to verify the address, then log in.',
      });
    }

    return issueSession(res, user, req, 201, {
      verificationRequired: false,
      emailSent: delivery.delivered,
      devVerifyUrl: delivery.devLink || null,
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }
    console.error(err);
    return res.status(500).json({ message: 'Could not create account. Please try again.' });
  }
};

// POST /api/auth/login
export const login = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = asString(req.body.password);

    if (!isEmail(email)) return res.status(400).json({ message: 'Please enter a valid email address' });
    if (!password) return res.status(400).json({ message: 'Please enter your password' });

    const user = await User.findOne({ email }).select('+password +loginAttempts +lockUntil');
    if (!user) return res.status(401).json({ message: 'Incorrect email or password' });

    if (user.isLocked) {
      return res.status(423).json({
        message: 'Too many failed attempts. This account is locked for 30 minutes.',
      });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      await user.incrementLoginAttempts();
      // Same message whether the address exists or the password is wrong
      return res.status(401).json({ message: 'Incorrect email or password' });
    }

    await user.resetLoginAttempts();

    if (verificationRequired() && !user.emailVerified) {
      return res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Verify your email address before logging in.',
        email: user.email,
      });
    }

    if (process.env.SECURITY_ALERTS === 'true') {
      sendLoginAlertEmail(user, req.ip).catch(() => {});
    }

    return issueSession(res, user, req, 200);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Could not log in. Please try again.' });
  }
};

// POST /api/auth/logout
export const logout = async (req, res) => {
  try {
    const token = req.cookies?.token || req.token;
    if (token && req.user) {
      const session = await req.user.getSessionByToken(token);
      if (session) await req.user.removeSessionById(session._id);
    }
  } catch (err) {
    console.error('Logout cleanup failed:', err.message);
  }
  res.clearCookie('token', cookieOptions());
  res.json({ message: 'Logged out' });
};

// GET /api/auth/me
export const me = async (req, res) => {
  res.json({ user: selfProfile(req.user) });
};

// POST /api/auth/check-password  (used before destructive actions)
export const checkPassword = async (req, res) => {
  const password = asString(req.body.password);
  const user = await User.findById(req.user._id).select('+password');
  const ok = await bcrypt.compare(password, user.password);
  res.json({ valid: ok });
};

// Kept for the account deletion flow so the rules live in one place
export const verifyPassword = async (user, password) => {
  const fresh = await User.findById(user._id).select('+password');
  return bcrypt.compare(asString(password), fresh.password);
};
