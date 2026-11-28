import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// At least 8 characters, with at least one letter and one number
const PASSWORD_RE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Cookie settings. Defaults: in production the frontend and backend are usually
// on different domains, so the cookie is SameSite=None and Secure (HTTPS).
// Override with COOKIE_SECURE / COOKIE_SAMESITE in .env (see .env.example).
const cookieOptions = () => {
  const isProd = process.env.NODE_ENV === 'production';
  const secure = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd;
  const sameSite = process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax');
  return {
    httpOnly: true, // JavaScript cannot read it (protects against XSS)
    secure,
    sameSite,
  };
};

// Creates a JWT, stores it in the cookie, and sends the user back
const sendToken = (res, user, status = 200) => {
  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.cookie('token', token, { ...cookieOptions(), maxAge: WEEK_MS });
  res.status(status).json({
    user: { _id: user._id, name: user.name, email: user.email },
  });
};

const asString = (v) => (typeof v === 'string' ? v : '');

// POST /api/auth/signup
export const signup = async (req, res) => {
  try {
    const name = asString(req.body.name).trim();
    const email = asString(req.body.email).trim().toLowerCase();
    const password = asString(req.body.password);
    const confirmPassword = asString(req.body.confirmPassword);

    if (!name) return res.status(400).json({ message: 'Please enter your name' });
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (!PASSWORD_RE.test(password)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include a letter and a number',
      });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ message: 'Passwords do not match' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }

    const hashed = await bcrypt.hash(password, 12); // 12 salt rounds
    const user = await User.create({ name, email, password: hashed });
    sendToken(res, user, 201);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }
    console.error(err);
    res.status(500).json({ message: 'Could not create account. Please try again.' });
  }
};

// POST /api/auth/login
export const login = async (req, res) => {
  try {
    const email = asString(req.body.email).trim().toLowerCase();
    const password = asString(req.body.password);

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ message: 'Please enter a valid email address' });
    }
    if (!password) {
      return res.status(400).json({ message: 'Please enter your password' });
    }

    // password has select:false, so ask for it explicitly
    const user = await User.findOne({ email }).select('+password');
    const match = user ? await bcrypt.compare(password, user.password) : false;

    // Same message for unknown email and wrong password so attackers can't
    // discover which emails are registered
    if (!match) {
      return res.status(401).json({ message: 'Incorrect email or password' });
    }

    sendToken(res, user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not log in. Please try again.' });
  }
};

// POST /api/auth/logout
export const logout = (req, res) => {
  res.clearCookie('token', cookieOptions());
  res.json({ message: 'Logged out' });
};

// GET /api/auth/me (used by the frontend to restore the session on page load)
export const me = (req, res) => {
  const { _id, name, email } = req.user;
  res.json({ user: { _id, name, email } });
};
