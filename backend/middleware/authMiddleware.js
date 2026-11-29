import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const readToken = (req) => {
  if (req.cookies?.token) return req.cookies.token;
  const header = req.get('authorization') || '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return null;
};

export const protect = async (req, res, next) => {
  try {
    const token = readToken(req);
    if (!token) return res.status(401).json({ message: 'Not authenticated' });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (!user) return res.status(401).json({ message: 'This account no longer exists' });

    // A password change or "sign out everywhere" bumps the version and kills old tokens
    if ((decoded.v || 0) !== (user.sessionVersion || 0)) {
      return res.status(401).json({ message: 'Session expired. Please log in again.' });
    }

    req.user = user;
    req.token = token;
    next();
  } catch {
    return res.status(401).json({ message: 'Session expired. Please log in again.' });
  }
};

// Same check, but a missing session is not an error. Used by public profile lookups.
export const optionalAuth = async (req, res, next) => {
  const token = readToken(req);
  if (!token) return next();
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id);
    if (user && (decoded.v || 0) === (user.sessionVersion || 0)) req.user = user;
  } catch {
    /* ignore: treat as signed out */
  }
  next();
};
