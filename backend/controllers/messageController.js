import Message from '../models/Message.js';
import User from '../models/User.js';
import ContactRequest from '../models/ContactRequest.js';
import { decryptText, encryptText } from '../utils/security.js';
import { getRelationship, isValidObjectId } from '../utils/relationship.js';
import { getIO } from '../socket/socket.js';
import { sendPushToUser } from '../utils/push.js';
import { asString, MAX_MESSAGE_LENGTH } from '../utils/validate.js';

const PAGE_SIZE = 60;
// How many messages a stranger may send before their request has to be accepted
const PENDING_MESSAGE_LIMIT = 5;

const otherParty = (message, me) =>
  String(message.sender) === String(me) ? message.receiver : message.sender;

// Short text used on a lock-screen notification
const pushPreview = (payload) => {
  if (payload.type === 'image') return 'Photo';
  if (payload.type === 'audio') return 'Voice message';
  if (payload.type === 'video') return 'Video';
  if (payload.type === 'file') return 'Attachment';
  return String(payload.text || '').slice(0, 120) || 'New message';
};

const shape = (message, me, peerAllowsReceipts) => {
  const own = String(message.sender) === String(me);
  return {
    _id: message._id,
    sender: message.sender,
    receiver: message.receiver,
    text: message.deleted ? '' : decryptText(message.text),
    type: message.type,
    media: message.media || null,
    read: own ? (peerAllowsReceipts ? !!message.read : false) : !!message.read,
    edited: !!message.edited,
    deleted: !!message.deleted,
    request: !!message.request,
    createdAt: message.createdAt,
    reactions: (message.reactions || []).map((r) => ({ user: r.user, emoji: r.emoji })),
    replyTo: message.replyTo && message.replyTo._id
      ? {
          _id: message.replyTo._id,
          text: message.replyTo.deleted ? 'Message deleted' : decryptText(message.replyTo.text),
          sender: message.replyTo.sender,
          type: message.replyTo.type,
        }
      : null,
  };
};

// GET /api/messages/:userId?before=<iso date>
export const getMessages = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });
    if (String(req.user._id) === String(userId)) {
      return res.status(400).json({ message: 'You cannot open a chat with yourself' });
    }

    const { state, request } = await getRelationship(req.user._id, userId);
    if (state === 'blocked_me' || state === 'blocked_by_me') {
      return res.status(403).json({ message: 'You cannot open this conversation' });
    }

    const peer = await User.findById(userId).select(
      'name username avatar bio isOnline lastSeen settings'
    );
    if (!peer) return res.status(404).json({ message: 'User not found' });

    // Strangers can open an empty thread so they can type the first message.
    // Anything that already exists behind a declined request stays hidden.
    if (!['accepted', 'request_sent', 'request_received'].includes(state)) {
      return res.json({
        messages: [],
        hasMore: false,
        peer: peer.publicProfile(),
        request: { state, id: null },
      });
    }

    const query = {
      $or: [
        { sender: req.user._id, receiver: userId },
        { sender: userId, receiver: req.user._id },
      ],
      deletedFor: { $ne: req.user._id },
    };

    const before = req.query.before;
    if (before) {
      const date = new Date(before);
      if (!Number.isNaN(date.getTime())) query.createdAt = { $lt: date };
    }

    // Opening a conversation marks their messages as read. Both database calls
    // go out together instead of one after the other, which halves the wait.
    const [updated, rows] = await Promise.all([
      Message.updateMany(
        { sender: userId, receiver: req.user._id, read: false },
        { $set: { read: true, readAt: new Date() } }
      ),
      Message.find(query)
        .select('-deletedFor -readAt')
        .sort({ createdAt: -1 })
        .limit(PAGE_SIZE + 1)
        .populate('replyTo', 'text sender deleted type')
        .lean(),
    ]);

    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
    const peerAllowsReceipts = peer.settings?.readReceipts !== false;
    const messages = page.reverse().map((m) => {
      const shaped = shape(m, req.user._id, peerAllowsReceipts);
      // Everything from the other person is read once the thread is open,
      // including the rows this request just updated.
      if (String(m.receiver) === String(req.user._id)) shaped.read = true;
      return shaped;
    });

    if (updated.modifiedCount) {
      getIO().to(`user:${userId}`).emit('messages_read', {
        by: req.user._id,
        count: updated.modifiedCount,
      });
    }

    res.json({
      messages,
      hasMore,
      peer: peer.publicProfile(),
      request: { state, id: request?._id || null },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load messages' });
  }
};

// POST /api/messages/send/:userId
export const sendMessage = async (req, res) => {
  try {
    const { userId } = req.params;
    const text = asString(req.body.text).trim();
    const mediaInput = req.body.media && typeof req.body.media === 'object' ? req.body.media : null;
    const replyTo = req.body.replyTo || null;

    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });
    if (String(req.user._id) === String(userId)) {
      return res.status(400).json({ message: 'You cannot message yourself' });
    }
    if (!text && !mediaInput) return res.status(400).json({ message: 'Message cannot be empty' });
    if (text.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({ message: `Messages are limited to ${MAX_MESSAGE_LENGTH} characters` });
    }

    const receiver = await User.findById(userId).select(
      'name username avatar bio isOnline lastSeen settings'
    );
    if (!receiver) return res.status(404).json({ message: 'User not found' });

    let { state, request } = await getRelationship(req.user._id, userId);

    if (state === 'blocked_me' || state === 'blocked_by_me') {
      return res.status(403).json({ message: 'You cannot message this person' });
    }
    if (state === 'declined_by_me') {
      return res.status(403).json({ message: 'You declined this conversation' });
    }

    let requestJustCreated = false;
    let acceptedJustNow = false;
    // getRelationship returns a lean row; mutations need the document
    let requestDoc = request ? await ContactRequest.findById(request._id) : null;

    if (state === 'none' || state === 'declined_by_them') {
      const preview = text.slice(0, 200);
      if (requestDoc) {
        requestDoc.status = 'pending';
        requestDoc.from = req.user._id;
        requestDoc.to = userId;
        requestDoc.message = preview;
        requestDoc.pendingMessageCount = 0;
        requestDoc.respondedAt = null;
        await requestDoc.save();
      } else {
        requestDoc = await ContactRequest.create({
          from: req.user._id,
          to: userId,
          message: preview,
        });
      }
      state = 'request_sent';
      requestJustCreated = true;
    }

    if (state === 'request_sent') {
      if ((requestDoc.pendingMessageCount || 0) >= PENDING_MESSAGE_LIMIT) {
        return res.status(429).json({
          message: 'Message request limit reached. Wait for them to accept before sending more.',
        });
      }
      requestDoc.pendingMessageCount = (requestDoc.pendingMessageCount || 0) + 1;
      await requestDoc.save();
    }

    if (state === 'request_received') {
      // Replying to someone who asked to talk is the same as accepting
      requestDoc.status = 'accepted';
      requestDoc.respondedAt = new Date();
      await requestDoc.save();
      state = 'accepted';
      acceptedJustNow = true;
    }

    if (replyTo) {
      if (!isValidObjectId(replyTo)) return res.status(400).json({ message: 'Invalid reply' });
      const original = await Message.findById(replyTo).select('sender receiver');
      // The quoted message must belong to this exact conversation, not merely to
      // one of the two people, so a thread cannot quote an unrelated chat.
      const parts = original
        ? [String(original.sender), String(original.receiver)].sort()
        : [];
      const wanted = [String(req.user._id), String(userId)].sort();
      if (!original || parts[0] !== wanted[0] || parts[1] !== wanted[1]) {
        return res.status(400).json({ message: 'Invalid reply' });
      }
    }

    const messageData = {
      sender: req.user._id,
      receiver: userId,
      text: encryptText(text),
      type: 'text',
      request: state !== 'accepted',
    };
    if (replyTo) messageData.replyTo = replyTo;
    if (mediaInput) {
      const allowedTypes = ['image', 'audio', 'video', 'file'];
      messageData.type = allowedTypes.includes(mediaInput.type) ? mediaInput.type : 'file';

      // Attachments must be files this server wrote, never an arbitrary URL.
      const url = String(mediaInput.url || '');
      if (!/^\/uploads\/(attachments|voices)\/[A-Za-z0-9._-]+$/.test(url)) {
        return res.status(400).json({ message: 'That attachment is not valid' });
      }

      const duration = Math.min(600, Math.max(0, Number(mediaInput.duration) || 0));
      messageData.media = {
        url,
        filename: String(mediaInput.filename || '').slice(0, 200),
        mimeType: String(mediaInput.mimeType || '').slice(0, 100),
        size: Math.max(0, Number(mediaInput.size) || 0),
        ...(duration ? { duration } : {}),
      };
    }

    const created = await Message.create(messageData);
    if (replyTo) await created.populate('replyTo', 'text sender deleted type');

    const payload = shape(created, req.user._id, receiver.settings?.readReceipts !== false);
    const io = getIO();

    io.to(`user:${userId}`).emit('newMessage', { ...payload, senderProfile: req.user.publicProfile() });
    io.to(`user:${req.user._id}`).emit('newMessage', payload);

    if (requestJustCreated && requestDoc) {
      io.to(`user:${userId}`).emit('request:new', {
        requestId: requestDoc._id,
        from: req.user.publicProfile(),
        message: requestDoc.message,
        createdAt: requestDoc.createdAt,
      });
    }
    if (acceptedJustNow) {
      io.to(`user:${userId}`).emit('request:accepted', { userId: req.user._id });
      io.to(`user:${req.user._id}`).emit('request:accepted', { userId: userId });
    }

    res.status(201).json({ message: payload, requestState: state });

    // Fire and forget: a lock-screen alert must not add to send latency.
    if (receiver.settings?.notifications !== false) {
      sendPushToUser(userId, {
        title: req.user.name,
        body: pushPreview(payload),
        tag: `chat-${req.user._id}`,
        data: { type: 'message', from: String(req.user._id), url: '/' },
      }).catch(() => {});
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not send the message' });
  }
};

// PATCH /api/messages/:messageId
export const editMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const text = asString(req.body.text).trim();

    if (!isValidObjectId(messageId)) return res.status(400).json({ message: 'Invalid message id' });
    if (!text) return res.status(400).json({ message: 'Message cannot be empty' });
    if (text.length > MAX_MESSAGE_LENGTH) return res.status(400).json({ message: 'Message is too long' });

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: 'Message not found' });
    if (String(message.sender) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only edit your own messages' });
    }
    if (message.deleted) return res.status(400).json({ message: 'This message was deleted' });

    message.text = encryptText(text);
    message.edited = true;
    await message.save();

    const payload = {
      _id: message._id,
      text,
      edited: true,
      sender: message.sender,
      receiver: message.receiver,
    };
    const io = getIO();
    io.to(`user:${message.sender}`).emit('message_edited', payload);
    io.to(`user:${message.receiver}`).emit('message_edited', payload);

    res.json({ message: payload });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not edit the message' });
  }
};

// DELETE /api/messages/:messageId  { forEveryone: boolean }
export const deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const forEveryone = req.body.forEveryone !== false;

    if (!isValidObjectId(messageId)) return res.status(400).json({ message: 'Invalid message id' });

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: 'Message not found' });

    const isMine = String(message.sender) === String(req.user._id);
    const isTheirs = String(message.receiver) === String(req.user._id);
    if (!isMine && !isTheirs) return res.status(403).json({ message: 'Not your conversation' });

    if (!forEveryone) {
      await Message.updateOne({ _id: message._id }, { $addToSet: { deletedFor: req.user._id } });
      getIO().to(`user:${req.user._id}`).emit('message_removed', { messageId: message._id });
      return res.json({ message: 'Message removed for you' });
    }

    if (!isMine) return res.status(403).json({ message: 'You can only unsend your own messages' });
    if (message.deleted) return res.json({ message: 'Already deleted' });

    message.deleted = true;
    message.deletedAt = new Date();
    message.text = '';
    message.media = undefined;
    message.reactions = [];
    await message.save();

    const payload = { messageId: message._id, forEveryone: true };
    getIO().to(`user:${message.sender}`).emit('message_deleted', payload);
    getIO().to(`user:${message.receiver}`).emit('message_deleted', payload);

    res.json({ message: 'Message unsent' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not delete the message' });
  }
};

// POST /api/messages/:messageId/react
export const toggleReaction = async (req, res) => {
  try {
    const { messageId } = req.params;
    const emoji = asString(req.body.emoji).trim();

    if (!isValidObjectId(messageId)) return res.status(400).json({ message: 'Invalid message id' });
    if (!emoji || emoji.length > 16) return res.status(400).json({ message: 'Pick a valid reaction' });

    const message = await Message.findById(messageId);
    if (!message) return res.status(404).json({ message: 'Message not found' });
    if (message.deleted) return res.status(400).json({ message: 'This message was deleted' });

    const participant = [String(message.sender), String(message.receiver)].includes(String(req.user._id));
    if (!participant) return res.status(403).json({ message: 'Not your conversation' });

    const existing = message.reactions.findIndex(
      (r) => String(r.user) === String(req.user._id) && r.emoji === emoji
    );
    if (existing >= 0) message.reactions.splice(existing, 1);
    else message.reactions.push({ user: req.user._id, emoji });

    await message.save();

    const payload = {
      messageId: message._id,
      reactions: message.reactions.map((r) => ({ user: r.user, emoji: r.emoji })),
    };
    const io = getIO();
    io.to(`user:${message.sender}`).emit('message_reacted', payload);
    io.to(`user:${message.receiver}`).emit('message_reacted', payload);

    res.json(payload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not save the reaction' });
  }
};

// POST /api/messages/:userId/read
export const markConversationRead = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!isValidObjectId(userId)) return res.status(400).json({ message: 'Invalid user id' });

    const result = await Message.updateMany(
      { sender: userId, receiver: req.user._id, read: false },
      { $set: { read: true, readAt: new Date() } }
    );

    if (result.modifiedCount) {
      getIO().to(`user:${userId}`).emit('messages_read', {
        by: req.user._id,
        count: result.modifiedCount,
      });
    }

    res.json({ marked: result.modifiedCount });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not update the conversation' });
  }
};

