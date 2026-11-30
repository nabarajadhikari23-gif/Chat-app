import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import Message from '../models/Message.js';
import ContactRequest from '../models/ContactRequest.js';
import { decryptText } from '../utils/security.js';
import { adminEmails, isAdminEmail } from '../utils/admin.js';
import { pushConfigured } from '../utils/push.js';
import { mailerConfigured } from '../utils/mailer.js';
import { isValidObjectId } from '../utils/relationship.js';
import { getIO } from '../socket/socket.js';
import {
  asString,
  escapeRegex,
  isEmail,
  isStrongPassword,
  normalizeEmail,
  normalizeUsername,
  USERNAME_RE,
} from '../utils/validate.js';

const MAX_LIMIT = 100;

// A password in the database is a one-way bcrypt hash. This describes it so the
// console can show what is stored, without pretending the original is readable.
const passwordMeta = (hash) => {
  if (!hash) return { algorithm: 'unknown', cost: null, preview: '', length: 0 };
  const match = /^\$2[aby]\$(\d{2})\$/.exec(hash);
  return {
    algorithm: hash.startsWith('$2') ? 'bcrypt' : 'unknown',
    cost: match ? Number(match[1]) : null,
    preview: `${hash.slice(0, 7)}…${hash.slice(-4)}`,
    length: hash.length,
  };
};

const limitOf = (value, fallback = 40) => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, 1), MAX_LIMIT);
};

const personOf = (user) =>
  user
    ? {
        _id: user._id,
        name: user.name,
        username: user.username || '',
        email: user.email || '',
        avatar: user.avatar || '',
      }
    : null;

// Admin shape of a user: unlike the public profile this does include the email,
// because the console is what makes verification and password resets possible.
const shapeUser = (user, counts = {}) => ({
  _id: user._id,
  name: user.name,
  username: user.username || '',
  email: user.email,
  avatar: user.avatar || '',
  bio: user.bio || '',
  emailVerified: !!user.emailVerified,
  phone: user.phone || '',
  phoneVerified: !!user.phoneVerified,
  isOnline: !!user.isOnline,
  lastSeen: user.lastSeen,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
  locked: !!(user.lockUntil && user.lockUntil > Date.now()),
  lockUntil: user.lockUntil || null,
  devices: (user.activeSessions || []).length,
  messages: (counts.sent || 0) + (counts.received || 0),
  isAdmin: isAdminEmail(user.email),
});

// GET /api/admin/overview
export const getOverview = async (req, res) => {
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const [
      users,
      verified,
      online,
      messages,
      pending,
      accepted,
      newUsers,
      newMessages,
      recentUsers,
      recentMessages,
    ] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ emailVerified: true }),
      User.countDocuments({ isOnline: true }),
      Message.countDocuments(),
      ContactRequest.countDocuments({ status: 'pending' }),
      ContactRequest.countDocuments({ status: 'accepted' }),
      User.countDocuments({ createdAt: { $gte: since } }),
      Message.countDocuments({ createdAt: { $gte: since } }),
      User.find().sort({ createdAt: -1 }).limit(5).select('name username email avatar createdAt emailVerified').lean(),
      Message.find()
        .sort({ createdAt: -1 })
        .limit(6)
        .populate('sender', 'name username')
        .populate('receiver', 'name username')
        .lean(),
    ]);

    res.json({
      counts: { users, verified, online, messages, pendingRequests: pending, conversations: accepted },
      last24h: { users: newUsers, messages: newMessages },
      recentUsers: recentUsers.map((u) => ({
        _id: u._id,
        name: u.name,
        username: u.username || '',
        email: u.email,
        avatar: u.avatar || '',
        emailVerified: !!u.emailVerified,
        createdAt: u.createdAt,
      })),
      recentMessages: recentMessages.map((m) => ({
        _id: m._id,
        text: m.deleted ? '' : decryptText(m.text).slice(0, 90),
        deleted: !!m.deleted,
        type: m.type,
        createdAt: m.createdAt,
        sender: m.sender ? { _id: m.sender._id, name: m.sender.name } : null,
        receiver: m.receiver ? { _id: m.receiver._id, name: m.receiver.name } : null,
      })),
      system: {
        node: process.version,
        environment: process.env.NODE_ENV || 'development',
        uptime: Math.round(process.uptime()),
        memory: Math.round(process.memoryUsage().rss / 1024 / 1024),
        database: User.db?.readyState === 1 ? 'connected' : 'unavailable',
        // Why a feature might be quiet is usually answered by these three.
        adminEmails: adminEmails(),
        push: pushConfigured() ? 'configured' : 'off (no VAPID keys)',
        email: mailerConfigured ? 'configured' : 'off (no SMTP)',
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load the console overview' });
  }
};

// GET /api/admin/users?q=&limit=
export const listUsers = async (req, res) => {
  try {
    const term = asString(req.query.q).trim();
    const filter = {};

    if (term) {
      const rx = new RegExp(escapeRegex(term.slice(0, 60)), 'i');
      filter.$or = [{ name: rx }, { username: rx }, { email: rx }];
    }

    const users = await User.find(filter)
      .sort({ createdAt: -1 })
      .limit(limitOf(req.query.limit, 60))
      .select('+lockUntil')
      .lean();

    const ids = users.map((u) => u._id);
    const [sent, received] = await Promise.all([
      Message.aggregate([{ $match: { sender: { $in: ids } } }, { $group: { _id: '$sender', count: { $sum: 1 } } }]),
      Message.aggregate([{ $match: { receiver: { $in: ids } } }, { $group: { _id: '$receiver', count: { $sum: 1 } } }]),
    ]);

    const sentBy = new Map(sent.map((row) => [String(row._id), row.count]));
    const receivedBy = new Map(received.map((row) => [String(row._id), row.count]));

    res.json({
      users: users.map((user) =>
        shapeUser(user, { sent: sentBy.get(String(user._id)), received: receivedBy.get(String(user._id)) })
      ),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load users' });
  }
};

// GET /api/admin/users/:id — everything the database holds for one account
export const getUserDetail = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });

    const user = await User.findById(id).select('+password +loginAttempts +lockUntil');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const [sent, received, links] = await Promise.all([
      Message.countDocuments({ sender: id }),
      Message.countDocuments({ receiver: id }),
      ContactRequest.find({ $or: [{ from: id }, { to: id }] })
        .sort({ updatedAt: -1 })
        .limit(40)
        .populate('from', 'name username email avatar')
        .populate('to', 'name username email avatar')
        .lean(),
    ]);

    res.json({
      user: {
        ...shapeUser(user, { sent, received }),
        password: passwordMeta(user.password),
        loginAttempts: user.loginAttempts || 0,
        sessionVersion: user.sessionVersion || 0,
      },
      sessions: (user.activeSessions || []).map((session) => ({
        id: session._id,
        userAgent: session.userAgent || 'Unknown device',
        ip: session.ip || '',
        createdAt: session.createdAt,
        lastActive: session.lastActive,
      })),
      conversations: links.map((row) => {
        const peer = String(row.from?._id) === String(id) ? row.to : row.from;
        return {
          _id: row._id,
          status: row.status,
          pendingMessageCount: row.pendingMessageCount || 0,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          peer: personOf(peer),
        };
      }),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load that account' });
  }
};

// POST /api/admin/users
export const createUser = async (req, res) => {
  try {
    const name = asString(req.body.name).trim();
    const email = normalizeEmail(req.body.email);
    const password = asString(req.body.password);
    const username = req.body.username ? normalizeUsername(req.body.username) : '';
    const verified = req.body.emailVerified !== false;

    if (!name || name.length > 50) {
      return res.status(400).json({ message: 'Name must be 1-50 characters' });
    }
    if (!isEmail(email)) return res.status(400).json({ message: 'Enter a valid email address' });
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include a letter and a number',
      });
    }
    if (username && !USERNAME_RE.test(username)) {
      return res.status(400).json({ message: 'Username must be 3-30 characters: letters, numbers, dots or underscores' });
    }

    const existing = await User.findOne({ $or: [{ email }, ...(username ? [{ username }] : [])] }).select('_id');
    if (existing) return res.status(409).json({ message: 'That email or username is already in use' });

    const created = await User.create({
      name,
      email,
      username: username || undefined,
      password: await bcrypt.hash(password, 12),
      emailVerified: verified,
    });

    res.status(201).json({ user: shapeUser(created) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'That email or username is already in use' });
    console.error(err);
    res.status(500).json({ message: 'Could not create the account' });
  }
};

// PATCH /api/admin/users/:id
export const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });

    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (req.body.name !== undefined) {
      const name = asString(req.body.name).trim();
      if (!name || name.length > 50) return res.status(400).json({ message: 'Name must be 1-50 characters' });
      user.name = name;
    }

    if (req.body.email !== undefined) {
      const email = normalizeEmail(req.body.email);
      if (!isEmail(email)) return res.status(400).json({ message: 'Enter a valid email address' });
      const taken = await User.findOne({ email, _id: { $ne: user._id } }).select('_id');
      if (taken) return res.status(409).json({ message: 'That email is already in use' });
      if (email !== user.email) {
        user.email = email;
        user.emailVerified = false;
      }
    }

    if (req.body.username !== undefined) {
      const username = normalizeUsername(req.body.username);
      if (username) {
        if (!USERNAME_RE.test(username)) {
          return res.status(400).json({ message: 'Username must be 3-30 characters: letters, numbers, dots or underscores' });
        }
        const taken = await User.findOne({ username, _id: { $ne: user._id } }).select('_id');
        if (taken) return res.status(409).json({ message: 'That username is already taken' });
        user.username = username;
      } else {
        user.username = undefined;
      }
    }

    if (req.body.bio !== undefined) {
      const bio = asString(req.body.bio).trim();
      if (bio.length > 160) return res.status(400).json({ message: 'Bio cannot exceed 160 characters' });
      user.bio = bio;
    }

    if (typeof req.body.emailVerified === 'boolean') {
      user.emailVerified = req.body.emailVerified;
      if (req.body.emailVerified) {
        user.emailVerificationToken = undefined;
        user.emailVerificationExpires = undefined;
      }
    }

    await user.save();
    res.json({ user: shapeUser(user) });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'That email or username is already taken' });
    console.error(err);
    res.status(500).json({ message: 'Could not update the account' });
  }
};

// POST /api/admin/users/:id/password
// Sets a new password without knowing the old one, signs every device out and
// clears any pending reset link.
export const setPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const password = asString(req.body.password);

    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });
    if (String(id) === String(req.user._id)) {
      return res.status(400).json({ message: 'Change your own password from Settings' });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({
        message: 'Password must be at least 8 characters and include a letter and a number',
      });
    }

    const user = await User.findById(id).select('_id');
    if (!user) return res.status(404).json({ message: 'User not found' });

    await User.updateOne(
      { _id: id },
      {
        $set: { password: await bcrypt.hash(password, 12), loginAttempts: 0, activeSessions: [] },
        $unset: { lockUntil: 1, passwordResetToken: 1, passwordResetExpires: 1 },
        $inc: { sessionVersion: 1 },
      }
    );

    res.json({ message: 'Password updated. The account is signed out everywhere else.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not reset the password' });
  }
};

// POST /api/admin/users/:id/unlock
export const unlockUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });

    const result = await User.updateOne(
      { _id: id },
      { $set: { loginAttempts: 0 }, $unset: { lockUntil: 1 } }
    );
    if (!result.matchedCount) return res.status(404).json({ message: 'User not found' });

    res.json({ message: 'Failed attempts cleared. The account can sign in again.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not unlock the account' });
  }
};

// POST /api/admin/users/:id/sign-out
export const signOutUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });

    const result = await User.updateOne(
      { _id: id },
      { $set: { activeSessions: [] }, $inc: { sessionVersion: 1 } }
    );
    if (!result.matchedCount) return res.status(404).json({ message: 'User not found' });

    res.json({ message: 'Every device has been signed out' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not end those sessions' });
  }
};

// DELETE /api/admin/users/:id
export const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });
    if (String(id) === String(req.user._id)) {
      return res.status(400).json({ message: 'Delete your own account from Settings' });
    }

    const user = await User.findById(id).select('_id');
    if (!user) return res.status(404).json({ message: 'User not found' });

    await Promise.all([
      Message.deleteMany({ $or: [{ sender: id }, { receiver: id }] }),
      ContactRequest.deleteMany({ $or: [{ from: id }, { to: id }] }),
    ]);
    await User.deleteOne({ _id: id });

    res.json({ message: 'Account and its conversations were deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not delete the account' });
  }
};

// GET /api/admin/conversations?status=
export const listConversations = async (req, res) => {
  try {
    const filter = {};
    const status = asString(req.query.status);
    if (['pending', 'accepted', 'declined', 'blocked'].includes(status)) filter.status = status;

    const rows = await ContactRequest.find(filter)
      .sort({ updatedAt: -1 })
      .limit(limitOf(req.query.limit, 60))
      .populate('from', 'name username email avatar')
      .populate('to', 'name username email avatar')
      .lean();

    res.json({
      conversations: rows.map((row) => ({
        _id: row._id,
        status: row.status,
        message: row.message || '',
        pendingMessageCount: row.pendingMessageCount || 0,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        respondedAt: row.respondedAt,
        from: personOf(row.from),
        to: personOf(row.to),
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load conversations' });
  }
};

// DELETE /api/admin/conversations/:id  (the link and every message between them)
export const deleteConversation = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid conversation id' });

    const row = await ContactRequest.findById(id).select('from to');
    if (!row) return res.status(404).json({ message: 'Conversation not found' });

    await Promise.all([
      Message.deleteMany({
        $or: [
          { sender: row.from, receiver: row.to },
          { sender: row.to, receiver: row.from },
        ],
      }),
      ContactRequest.deleteOne({ _id: row._id }),
    ]);

    res.json({ message: 'Conversation and its messages were deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not delete the conversation' });
  }
};

// GET /api/admin/messages?userId=&type=&limit=
export const listMessages = async (req, res) => {
  try {
    const filter = {};
    const userId = asString(req.query.userId);

    if (userId) {
      if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });
      filter.$or = [{ sender: userId }, { receiver: userId }];
    }
    if (asString(req.query.type) === 'media') filter.type = { $ne: 'text' };

    const rows = await Message.find(filter)
      .sort({ createdAt: -1 })
      .limit(limitOf(req.query.limit, 60))
      .populate('sender', 'name username email')
      .populate('receiver', 'name username email')
      .lean();

    res.json({
      messages: rows.map((m) => ({
        _id: m._id,
        text: m.deleted ? '' : decryptText(m.text).slice(0, 600),
        deleted: !!m.deleted,
        edited: !!m.edited,
        read: !!m.read,
        request: !!m.request,
        type: m.type,
        media: m.media || null,
        createdAt: m.createdAt,
        sender: personOf(m.sender),
        receiver: personOf(m.receiver),
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load messages' });
  }
};

// DELETE /api/admin/messages/:id
export const deleteMessage = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid message id' });

    const removed = await Message.findByIdAndDelete(id);
    if (!removed) return res.status(404).json({ message: 'Message not found' });

    const io = getIO();
    const payload = { messageId: removed._id };
    io.to(`user:${removed.sender}`).emit('message_removed', payload);
    io.to(`user:${removed.receiver}`).emit('message_removed', payload);

    res.json({ message: 'Message deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not delete the message' });
  }
};
