import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Message from '../models/Message.js';
import ContactRequest from '../models/ContactRequest.js';
import { decryptText, hashToken } from '../utils/security.js';
import { getRelationship, isValidObjectId } from '../utils/relationship.js';
import { selfProfile } from './authController.js';
import { mailerConfigured, sendPasswordResetEmail, sendVerificationEmail } from '../utils/mailer.js';
import {
  asString, escapeRegex, isEmail, isStrongPassword, normalizeEmail, normalizeUsername, USERNAME_RE,
} from '../utils/validate.js';

const previewOf = (msg) => {
  if (!msg) return '';
  if (msg.deleted) return 'Message deleted';
  if (msg.type === 'image') return 'Photo';
  if (msg.type === 'file') return 'Attachment';
  if (msg.type === 'audio') return 'Voice message';
  if (msg.type === 'video') return 'Video';
  return decryptText(msg.text).slice(0, 120);
};

// GET /api/users/overview
// Everything the sidebar needs in one round trip: conversations, pending requests
// and contacts. Only people you have a message history with show up here.
export const getOverview = async (req, res) => {
  try {
    const me = req.user._id;

    const [rows, lastMessages, unreadRows] = await Promise.all([
      ContactRequest.find({ $or: [{ from: me }, { to: me }] }).lean(),
      Message.aggregate([
        { $match: { $or: [{ sender: me }, { receiver: me }], deletedFor: { $ne: me } } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: { $cond: [{ $eq: ['$sender', me] }, '$receiver', '$sender'] },
            lastMessage: { $first: '$$ROOT' },
          },
        },
      ]),
      Message.aggregate([
        { $match: { receiver: me, read: false, deleted: false } },
        { $group: { _id: '$sender', count: { $sum: 1 } } },
      ]),
    ]);

    const relationByPeer = new Map();
    for (const row of rows) {
      const peer = String(row.from) === String(me) ? String(row.to) : String(row.from);
      relationByPeer.set(peer, row);
    }

    const lastByPeer = new Map(lastMessages.map((row) => [String(row._id), row.lastMessage]));
    const unreadByPeer = new Map(unreadRows.map((row) => [String(row._id), row.count]));

    const peerIds = new Set([...lastByPeer.keys()]);
    for (const [peer, row] of relationByPeer) {
      // A request sent from a profile has no message behind it yet; it still has
      // to reach the other person, otherwise it can never be accepted.
      if (row.status === 'accepted' || row.status === 'pending') peerIds.add(peer);
    }

    const users = await User.find({ _id: { $in: [...peerIds] } })
      .select('name username avatar bio isOnline lastSeen settings.showOnlineStatus createdAt')
      .lean();
    const userById = new Map(users.map((u) => [String(u._id), u]));

    const chats = [];
    const requests = [];
    const contacts = [];

    for (const user of users) {
      const id = String(user._id);
      const row = relationByPeer.get(id);
      const last = lastByPeer.get(id);
      const profile = {
        _id: user._id,
        name: user.name,
        username: user.username || '',
        avatar: user.avatar || '',
        bio: user.bio || '',
        isOnline: user.settings?.showOnlineStatus === false ? false : !!user.isOnline,
        lastSeen: user.settings?.showOnlineStatus === false ? null : user.lastSeen,
      };
      const base = {
        ...profile,
        unreadCount: unreadByPeer.get(id) || 0,
        lastMessage: last
          ? {
              text: previewOf(last),
              createdAt: last.createdAt,
              sender: last.sender,
            }
          : null,
        requestState: 'accepted',
        requestId: row?._id || null,
        requestedAt: row?.createdAt || null,
      };

      if (row?.status === 'blocked') continue;

      if (row?.status === 'accepted') {
        chats.push(base);
        contacts.push(profile);
      } else if (row?.status === 'pending') {
        const mine = String(row.from) === String(me);
        if (mine) {
          chats.push({ ...base, requestState: 'request_sent' });
        } else {
          requests.push({
            ...base,
            requestState: 'request_received',
            requestMessage: row.message || '',
          });
        }
      }
    }

    const time = (item) => (item.lastMessage ? new Date(item.lastMessage.createdAt).getTime() : 0);
    chats.sort((a, b) => time(b) - time(a) || a.name.localeCompare(b.name));
    requests.sort((a, b) => new Date(b.requestedAt || 0) - new Date(a.requestedAt || 0));
    contacts.sort((a, b) => a.name.localeCompare(b.name));

    const unreadTotal = chats.reduce((sum, chat) => sum + chat.unreadCount, 0);

    res.json({ chats, requests, contacts, unreadTotal });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load your conversations' });
  }
};

// GET /api/users/search?q=
// People are only discoverable by name or @username, never by email.
export const searchUsers = async (req, res) => {
  try {
    const term = asString(req.query.q).trim();
    if (term.length < 2) return res.json({ users: [] });

    const rx = new RegExp(escapeRegex(term.slice(0, 40)), 'i');
    const rows = await User.find({
      _id: { $ne: req.user._id },
      $or: [{ name: rx }, { username: rx }],
    })
      .select('name username avatar bio isOnline lastSeen settings.showOnlineStatus')
      .limit(15)
      .lean();

    const relationships = await ContactRequest.find({
      $or: [
        { from: req.user._id, to: { $in: rows.map((r) => r._id) } },
        { to: req.user._id, from: { $in: rows.map((r) => r._id) } },
      ],
    }).lean();

    const stateFor = (id) => {
      const row = relationships.find(
        (r) => String(r.from) === String(id) || String(r.to) === String(id)
      );
      if (!row) return 'none';
      const mine = String(row.from) === String(req.user._id);
      if (row.status === 'accepted') return 'accepted';
      if (row.status === 'blocked') return mine ? 'blocked_by_me' : 'blocked_me';
      if (row.status === 'pending') return mine ? 'request_sent' : 'request_received';
      return mine ? 'declined_by_me' : 'declined_by_them';
    };

    const users = rows
      .map((u) => ({
        _id: u._id,
        name: u.name,
        username: u.username || '',
        avatar: u.avatar || '',
        bio: u.bio || '',
        isOnline: u.settings?.showOnlineStatus === false ? false : !!u.isOnline,
        lastSeen: u.settings?.showOnlineStatus === false ? null : u.lastSeen,
        relationship: stateFor(u._id),
      }))
      .filter((u) => u.relationship !== 'blocked_me' && u.relationship !== 'blocked_by_me');

    res.json({ users });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Search failed' });
  }
};

// GET /api/users/me
export const getMe = async (req, res) => {
  res.json({ user: selfProfile(req.user) });
};

// PATCH /api/users/me
export const updateMe = async (req, res) => {
  try {
    const updates = {};

    if (req.body.name !== undefined) {
      const name = asString(req.body.name).trim();
      if (!name || name.length > 50) {
        return res.status(400).json({ message: 'Name must be 1-50 characters' });
      }
      updates.name = name;
    }

    if (req.body.username !== undefined) {
      const username = normalizeUsername(req.body.username);
      if (username) {
        if (!USERNAME_RE.test(username)) {
          return res.status(400).json({
            message: 'Username must be 3-30 characters: letters, numbers, dots or underscores',
          });
        }
        const taken = await User.findOne({ username, _id: { $ne: req.user._id } }).select('_id');
        if (taken) return res.status(409).json({ message: 'That username is already taken' });
        updates.username = username;
      } else {
        updates.$unset = { username: 1 };
      }
    }

    if (req.body.bio !== undefined) {
      const bio = asString(req.body.bio).trim();
      if (bio.length > 160) return res.status(400).json({ message: 'Bio cannot exceed 160 characters' });
      updates.bio = bio;
    }

    if (req.body.phone !== undefined) {
      const phone = asString(req.body.phone).trim().slice(0, 24);
      updates.phone = phone;
      if (phone !== req.user.phone) updates.phoneVerified = false;
    }

    if (req.body.settings !== undefined && typeof req.body.settings === 'object') {
      const allowed = ['theme', 'notifications', 'showOnlineStatus', 'readReceipts', 'language'];
      const settings = {};
      for (const key of allowed) {
        const value = req.body.settings[key];
        if (value === undefined) continue;
        if (key === 'theme') {
          if (['light', 'dark', 'system'].includes(value)) settings[key] = value;
        } else if (key === 'language') {
          if (typeof value === 'string' && value.length <= 5) settings[key] = value;
        } else if (typeof value === 'boolean') {
          settings[key] = value;
        }
      }
      Object.assign(updates, Object.fromEntries(Object.entries(settings).map(([k, v]) => [`settings.${k}`, v])));
    }

    if (!Object.keys(updates).length) {
      return res.status(400).json({ message: 'Nothing to update' });
    }

    const unset = updates.$unset;
    delete updates.$unset;
    const query = unset ? { $set: updates, $unset: unset } : { $set: updates };

    const user = await User.findByIdAndUpdate(req.user._id, query, { new: true, runValidators: true });
    res.json({ user: selfProfile(user) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'That username is already taken' });
    console.error(err);
    res.status(500).json({ message: 'Could not update profile' });
  }
};

// GET /api/users/:id  (public profile of someone else)
export const getUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });

    const user = await User.findById(id).select(
      'name username avatar bio isOnline lastSeen settings.showOnlineStatus createdAt'
    );
    if (!user) return res.status(404).json({ message: 'User not found' });

    const { state } = await getRelationship(req.user._id, user._id);
    if (state === 'blocked_me') return res.status(404).json({ message: 'User not found' });

    res.json({ user: user.publicProfile(), relationship: state });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load that profile' });
  }
};

// POST /api/users/verify-email
export const verifyEmail = async (req, res) => {
  try {
    const token = asString(req.body.token || req.query.token);
    if (!token) return res.status(400).json({ message: 'Verification token required' });

    const user = await User.findOne({
      emailVerificationToken: hashToken(token),
      emailVerificationExpires: { $gt: Date.now() },
    });
    if (!user) {
      return res.status(400).json({ message: 'This verification link is invalid or has expired' });
    }

    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save();

    res.json({ message: 'Email verified. You can log in now.', email: user.email });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not verify email' });
  }
};

// POST /api/users/resend-verification
export const resendVerification = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email || req.user?.email);
    if (!isEmail(email)) return res.status(400).json({ message: 'Enter a valid email address' });

    const user = await User.findOne({ email }).select(
      '+emailVerificationToken +emailVerificationExpires'
    );

    // Same response either way so this cannot be used to discover accounts
    const generic = { message: 'If that account needs verification, a new link is on its way.' };
    if (!user || user.emailVerified) return res.json(generic);

    // The token survives for 24h; allow a new one at most every 60 seconds
    if (
      user.emailVerificationExpires &&
      user.emailVerificationExpires - Date.now() > 23 * 60 * 60 * 1000
    ) {
      return res.json(generic);
    }

    const token = user.generateEmailVerificationToken();
    await user.save();

    let delivery = { delivered: false };
    try {
      delivery = await sendVerificationEmail(user, token);
    } catch (err) {
      console.error('Verification email failed:', err.message);
    }

    const devLink = mailerConfigured ? null : delivery.devLink || `${process.env.APP_URL}/verify-email?token=${token}`;
    res.json({ ...generic, devVerifyUrl: process.env.NODE_ENV === 'production' ? null : devLink });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not send the verification email' });
  }
};

// POST /api/users/forgot-password
export const forgotPassword = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!isEmail(email)) return res.status(400).json({ message: 'Enter a valid email address' });

    const generic = { message: 'If an account exists for that address, a reset link is on its way.' };
    const user = await User.findOne({ email }).select('+passwordResetToken +passwordResetExpires');
    if (!user) return res.json(generic);

    if (user.passwordResetExpires && user.passwordResetExpires - Date.now() > 55 * 60 * 1000) {
      return res.json(generic);
    }

    const token = user.generatePasswordResetToken();
    await user.save();

    let delivery = { delivered: false };
    try {
      delivery = await sendPasswordResetEmail(user, token);
    } catch (err) {
      console.error('Reset email failed:', err.message);
    }

    const devLink = mailerConfigured ? null : delivery.devLink || `${process.env.APP_URL}/reset-password?token=${token}`;
    res.json({ ...generic, devResetUrl: process.env.NODE_ENV === 'production' ? null : devLink });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not process the request' });
  }
};

// POST /api/users/verify-reset-token
export const verifyResetToken = async (req, res) => {
  try {
    const token = asString(req.body.token);
    if (!token) return res.status(400).json({ message: 'Token required' });

    const user = await User.findOne({
      passwordResetToken: hashToken(token),
      passwordResetExpires: { $gt: Date.now() },
    }).select('_id');
    if (!user) return res.status(400).json({ message: 'This reset link is invalid or has expired' });

    res.json({ valid: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not check the link' });
  }
};

// POST /api/users/reset-password
export const resetPassword = async (req, res) => {
  try {
    const token = asString(req.body.token);
    const password = asString(req.body.password);
    const confirmPassword = asString(req.body.confirmPassword);

    if (!token) return res.status(400).json({ message: 'Reset token required' });
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include a letter and a number',
      });
    }
    if (password !== confirmPassword) return res.status(400).json({ message: 'Passwords do not match' });

    const user = await User.findOne({
      passwordResetToken: hashToken(token),
      passwordResetExpires: { $gt: Date.now() },
    }).select('+password');
    if (!user) return res.status(400).json({ message: 'This reset link is invalid or has expired' });

    user.password = await bcrypt.hash(password, 12);
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    user.activeSessions = [];
    await user.save();

    res.json({ message: 'Password updated. Log in with your new password.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not reset the password' });
  }
};

// PATCH /api/users/password
export const changePassword = async (req, res) => {
  try {
    const currentPassword = asString(req.body.currentPassword);
    const newPassword = asString(req.body.newPassword);
    const confirmPassword = asString(req.body.confirmPassword);

    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include a letter and a number',
      });
    }
    if (newPassword !== confirmPassword) return res.status(400).json({ message: 'Passwords do not match' });

    const user = await User.findById(req.user._id).select('+password');
    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match) return res.status(401).json({ message: 'Your current password is incorrect' });

    const sameAsOld = await bcrypt.compare(newPassword, user.password);
    if (sameAsOld) return res.status(400).json({ message: 'Choose a password you have not used before' });

    user.password = await bcrypt.hash(newPassword, 12);
    user.sessionVersion = (user.sessionVersion || 0) + 1;
    user.activeSessions = [];
    await user.save();

    // The version bump signed everyone out, including this tab, so start a new session
    const token = jwt.sign({ id: user._id, v: user.sessionVersion }, process.env.JWT_SECRET, {
      expiresIn: '7d',
    });
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === 'true' : isProd,
      sameSite: process.env.COOKIE_SAMESITE || (isProd ? 'none' : 'lax'),
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    await user.addSession(
      token,
      (req.get('user-agent') || 'Unknown device').slice(0, 200),
      (req.ip || '').slice(0, 60)
    );

    res.json({ message: 'Password changed. Other devices have been signed out.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not change the password' });
  }
};

// GET /api/users/sessions
export const getSessions = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select('+activeSessions.tokenHash');
    const token = req.cookies?.token || req.token;
    const currentHash = hashToken(token || '');

    const sessions = (user.activeSessions || []).map((s) => ({
      id: s._id,
      userAgent: s.userAgent,
      ip: s.ip,
      createdAt: s.createdAt,
      lastActive: s.lastActive,
      current: s.tokenHash === currentHash,
    }));

    res.json({ sessions });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load sessions' });
  }
};

// DELETE /api/users/sessions/:id
export const revokeSession = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid session' });

    const sessions = req.user.activeSessions || [];
    const target = sessions.find((s) => String(s._id) === String(id));
    if (!target) return res.status(404).json({ message: 'Session not found' });

    await req.user.removeSessionById(id);
    res.json({ message: 'Device signed out' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not sign out that device' });
  }
};

// POST /api/users/sessions/revoke-others
export const revokeOtherSessions = async (req, res) => {
  try {
    const session = await req.user.getSessionByToken(req.cookies?.token || req.token);
    if (!session) return res.status(400).json({ message: 'Could not identify this session' });

    await req.user.clearOtherSessions(session._id);
    res.json({ message: 'Every other device has been signed out' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not sign out the other devices' });
  }
};

// POST /api/users/send-phone-code
export const sendPhoneCode = async (req, res) => {
  try {
    const phone = asString(req.body.phone).trim();
    if (!/^\+?[0-9 ()-]{6,20}$/.test(phone)) {
      return res.status(400).json({ message: 'Enter a valid phone number' });
    }

    const user = await User.findById(req.user._id).select(
      '+phoneVerificationCode +phoneVerificationExpires'
    );
    if (user.phoneVerificationExpires && user.phoneVerificationExpires - Date.now() > 8 * 60 * 1000) {
      return res.status(429).json({ message: 'Wait a moment before asking for another code' });
    }

    user.phone = phone;
    const code = user.generatePhoneVerificationCode();
    await user.save();

    // An SMS gateway is not part of this deployment; the code is logged for setup.
    console.log(`[phone] verification code for ${phone}: ${code}`);
    res.json({ message: 'Verification code sent', devCode: process.env.NODE_ENV === 'production' ? undefined : code });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not send the code' });
  }
};

// POST /api/users/verify-phone
export const verifyPhone = async (req, res) => {
  try {
    const code = asString(req.body.code);
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ message: 'Enter the 6-digit code' });

    const user = await User.findById(req.user._id).select(
      '+phoneVerificationCode +phoneVerificationExpires'
    );
    if (!user.phone) return res.status(400).json({ message: 'Add a phone number first' });
    if (user.phoneVerified) return res.status(400).json({ message: 'Phone already verified' });

    if (user.phoneVerificationCode !== hashToken(code) || user.phoneVerificationExpires < Date.now()) {
      return res.status(400).json({ message: 'That code is invalid or has expired' });
    }

    user.phoneVerified = true;
    user.phoneVerificationCode = undefined;
    user.phoneVerificationExpires = undefined;
    await user.save();

    res.json({ message: 'Phone verified' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not verify the phone' });
  }
};

// DELETE /api/users/me
export const deleteMe = async (req, res) => {
  try {
    const password = asString(req.body.password);
    if (!password) return res.status(400).json({ message: 'Enter your password to confirm' });

    const user = await User.findById(req.user._id).select('+password');
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ message: 'Incorrect password' });

    await Promise.all([
      Message.deleteMany({ $or: [{ sender: user._id }, { receiver: user._id }] }),
      ContactRequest.deleteMany({ $or: [{ from: user._id }, { to: user._id }] }),
    ]);
    await User.findByIdAndDelete(user._id);

    res.clearCookie('token');
    res.json({ message: 'Your account and its messages have been deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not delete the account' });
  }
};

