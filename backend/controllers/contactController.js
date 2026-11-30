import ContactRequest from '../models/ContactRequest.js';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { getIO } from '../socket/socket.js';
import { isValidObjectId } from '../utils/relationship.js';
import { asString } from '../utils/validate.js';

const emitBoth = (a, b, event, payload) => {
  const io = getIO();
  io.to(`user:${a}`).emit(event, payload);
  io.to(`user:${b}`).emit(event, payload);
};

// Accept/decline/withdraw are addressed by request id. Older clients sent the
// other person's id instead, which only ever answered "Request not found", so
// both ids are accepted. `mine` says which side of the row belongs to the caller.
const findPendingRequest = async (meId, id, mine) => {
  const owner = mine === 'to' ? { to: meId } : { from: meId };
  const byId = await ContactRequest.findOne({ _id: id, status: 'pending', ...owner });
  if (byId) return byId;
  const peer = mine === 'to' ? { from: id } : { to: id };
  return ContactRequest.findOne({ ...peer, status: 'pending', ...owner });
};

// POST /api/contacts/request
export const sendContactRequest = async (req, res) => {
  try {
    const { userId } = req.body;
    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Valid user id required' });
    if (String(req.user._id) === String(userId)) {
      return res.status(400).json({ message: 'You cannot add yourself' });
    }

    const target = await User.findById(userId).select('_id');
    if (!target) return res.status(404).json({ message: 'User not found' });

    const existing = await ContactRequest.findOne({
      $or: [
        { from: req.user._id, to: userId },
        { from: userId, to: req.user._id },
      ],
    });

    if (existing?.status === 'accepted') return res.status(409).json({ message: 'Already connected' });
    if (existing?.status === 'blocked') return res.status(403).json({ message: 'Cannot send a request' });
    if (existing?.status === 'pending') {
      return res.status(409).json({
        message: String(existing.from) === String(req.user._id)
          ? 'Request already sent'
          : 'They already sent you a request',
      });
    }

    const note = asString(req.body.message).trim().slice(0, 200);
    let request;
    if (existing) {
      existing.status = 'pending';
      existing.from = req.user._id;
      existing.to = userId;
      existing.message = note;
      existing.pendingMessageCount = 0;
      existing.respondedAt = null;
      request = existing;
      await request.save();
    } else {
      request = await ContactRequest.create({ from: req.user._id, to: userId, message: note });
    }

    getIO().to(`user:${userId}`).emit('request:new', {
      requestId: request._id,
      from: req.user.publicProfile(),
      message: note,
      createdAt: request.createdAt,
    });

    res.status(201).json({ request });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not send the request' });
  }
};

// GET /api/contacts/requests  (incoming, pending)
export const getContactRequests = async (req, res) => {
  try {
    const rows = await ContactRequest.find({ to: req.user._id, status: 'pending' })
      .populate('from', 'name username avatar bio settings.showOnlineStatus')
      .sort({ createdAt: -1 })
      .lean();

    const requests = rows.filter((row) => row.from).map((row) => ({
      _id: row._id,
      message: row.message,
      createdAt: row.createdAt,
      from: {
        _id: row.from._id,
        name: row.from.name,
        username: row.from.username || '',
        avatar: row.from.avatar || '',
        bio: row.from.bio || '',
      },
    }));

    res.json({ requests });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load requests' });
  }
};

// GET /api/contacts/sent
export const getSentContactRequests = async (req, res) => {
  try {
    const requests = await ContactRequest.find({ from: req.user._id, status: 'pending' })
      .populate('to', 'name username avatar bio')
      .sort({ createdAt: -1 })
      .lean();
    res.json({ requests });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load sent requests' });
  }
};

// PATCH /api/contacts/requests/:id/accept
export const acceptContactRequest = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid request' });

    const request = await findPendingRequest(req.user._id, id, 'to');
    if (!request) return res.status(404).json({ message: 'Request not found' });

    request.status = 'accepted';
    request.respondedAt = new Date();
    await request.save();

    // Earlier messages were marked as request messages; from now on they are a normal chat
    await Message.updateMany(
      {
        $or: [
          { sender: request.from, receiver: request.to },
          { sender: request.to, receiver: request.from },
        ],
        request: true,
      },
      { $set: { request: false } }
    );

    emitBoth(request.from, request.to, 'request:accepted', {
      requestId: request._id,
      userId: req.user._id,
      by: req.user.publicProfile(),
    });

    res.json({ message: 'Request accepted', request });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not accept the request' });
  }
};

// PATCH /api/contacts/requests/:id/decline
export const declineContactRequest = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid request' });

    const request = await findPendingRequest(req.user._id, id, 'to');
    if (!request) return res.status(404).json({ message: 'Request not found' });

    request.status = 'declined';
    request.respondedAt = new Date();
    await request.save();

    getIO().to(`user:${request.from}`).emit('request:declined', { requestId: request._id });

    res.json({ message: 'Request declined' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not decline the request' });
  }
};

// DELETE /api/contacts/requests/:id  (withdraw my own pending request)
export const cancelContactRequest = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) return res.status(400).json({ message: 'Invalid request' });

    const request = await findPendingRequest(req.user._id, id, 'from');
    if (!request) return res.status(404).json({ message: 'Request not found' });

    // Messages sent with the request go with it
    await Message.deleteMany({
      $or: [
        { sender: request.from, receiver: request.to },
        { sender: request.to, receiver: request.from },
      ],
      request: true,
    });
    await ContactRequest.deleteOne({ _id: request._id });

    getIO().to(`user:${request.to}`).emit('request:cancelled', { requestId: request._id, from: req.user._id });

    res.json({ message: 'Request withdrawn' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not withdraw the request' });
  }
};

// GET /api/contacts
export const getContacts = async (req, res) => {
  try {
    const rows = await ContactRequest.find({
      $or: [{ from: req.user._id }, { to: req.user._id }],
      status: 'accepted',
    })
      .populate('from', 'name username avatar bio isOnline lastSeen settings.showOnlineStatus')
      .populate('to', 'name username avatar bio isOnline lastSeen settings.showOnlineStatus')
      .lean();

    const contacts = rows.filter((row) => row.from && row.to).map((row) => {
      const other = String(row.from._id) === String(req.user._id) ? row.to : row.from;
      const showStatus = other.settings?.showOnlineStatus !== false;
      return {
        _id: other._id,
        name: other.name,
        username: other.username || '',
        avatar: other.avatar || '',
        bio: other.bio || '',
        isOnline: showStatus ? !!other.isOnline : false,
        lastSeen: showStatus ? other.lastSeen : null,
      };
    });

    res.json({ contacts });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load contacts' });
  }
};

// DELETE /api/contacts/:userId
export const removeContact = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });

    const request = await ContactRequest.findOneAndDelete({
      $or: [
        { from: req.user._id, to: userId, status: 'accepted' },
        { from: userId, to: req.user._id, status: 'accepted' },
      ],
    });
    if (!request) return res.status(404).json({ message: 'Contact not found' });

    getIO().to(`user:${userId}`).emit('contact:removed', { by: req.user._id });
    res.json({ message: 'Contact removed' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not remove the contact' });
  }
};

// POST /api/contacts/block/:userId
export const blockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });
    if (String(req.user._id) === String(userId)) {
      return res.status(400).json({ message: 'You cannot block yourself' });
    }

    const target = await User.findById(userId).select('_id');
    if (!target) return res.status(404).json({ message: 'User not found' });

    await ContactRequest.findOneAndUpdate(
      { $or: [{ from: req.user._id, to: userId }, { from: userId, to: req.user._id }] },
      { from: req.user._id, to: userId, status: 'blocked', respondedAt: new Date() },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    getIO().to(`user:${userId}`).emit('contact:removed', { by: req.user._id });
    res.json({ message: 'User blocked' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not block this person' });
  }
};

// DELETE /api/contacts/block/:userId
export const unblockUser = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });

    const removed = await ContactRequest.findOneAndDelete({
      from: req.user._id,
      to: userId,
      status: 'blocked',
    });
    if (!removed) return res.status(404).json({ message: 'This person is not blocked' });

    res.json({ message: 'User unblocked' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not unblock this person' });
  }
};

// GET /api/contacts/blocked
export const getBlockedUsers = async (req, res) => {
  try {
    const rows = await ContactRequest.find({ from: req.user._id, status: 'blocked' })
      .populate('to', 'name username avatar')
      .lean();

    res.json({
      blocked: rows
        .filter((r) => r.to)
        .map((r) => ({
          _id: r.to._id,
          name: r.to.name,
          username: r.to.username || '',
          avatar: r.to.avatar || '',
        })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load blocked people' });
  }
};
