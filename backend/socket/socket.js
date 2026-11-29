import { Server } from 'socket.io';
import { parse } from 'cookie';
import jwt from 'jsonwebtoken';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { getRelationship } from '../utils/relationship.js';

let io;
// userId -> open connection count (several tabs are one person)
const onlineUsers = new Map();
// userId -> { peerId, callId, startedAt } while a call is in progress
const activeCalls = new Map();

const readToken = (socket) => {
  const fromAuth = socket.handshake.auth?.token;
  if (fromAuth) return fromAuth;
  const cookies = parse(socket.handshake.headers.cookie || '');
  return cookies.token || null;
};

const endCallFor = (userId) => {
  const call = activeCalls.get(String(userId));
  if (!call) return null;
  activeCalls.delete(String(userId));
  activeCalls.delete(String(call.peerId));
  return call;
};

// Only people with an accepted conversation may ring each other.
const canCall = async (fromId, toId) => {
  const { state } = await getRelationship(fromId, toId);
  return state === 'accepted';
};

export const initSocket = (server, allowedOrigins) => {
  io = new Server(server, {
    cors: { origin: allowedOrigins, credentials: true },
    maxHttpBufferSize: 1e6,
  });

  io.use(async (socket, next) => {
    try {
      const token = readToken(socket);
      if (!token) return next(new Error('Not authenticated'));

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(decoded.id).select(
        'name username avatar settings sessionVersion'
      );
      if (!user) return next(new Error('Account not found'));
      if ((decoded.v || 0) !== (user.sessionVersion || 0)) {
        return next(new Error('Session expired'));
      }

      socket.userId = String(user._id);
      socket.profile = {
        _id: user._id,
        name: user.name,
        username: user.username || '',
        avatar: user.avatar || '',
      };
      next();
    } catch {
      next(new Error('Invalid or expired session'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.userId;

    socket.join(`user:${userId}`);
    await User.updateOne({ _id: userId }, { $set: { isOnline: true, lastSeen: new Date() } });

    const count = onlineUsers.get(userId) || 0;
    onlineUsers.set(userId, count + 1);
    if (count === 0) {
      io.emit('user_status_changed', { userId, isOnline: true, lastSeen: new Date() });
    }
    socket.emit('online_users', [...onlineUsers.keys()]);

    socket.on('typing', ({ to } = {}) => {
      if (to) io.to(`user:${to}`).emit('typing', { from: userId });
    });

    socket.on('stop_typing', ({ to } = {}) => {
      if (to) io.to(`user:${to}`).emit('stop_typing', { from: userId });
    });

    socket.on('mark_read', async ({ from } = {}) => {
      if (!from) return;
      try {
        const result = await Message.updateMany(
          { sender: from, receiver: userId, read: false },
          { $set: { read: true, readAt: new Date() } }
        );
        if (result.modifiedCount) {
          io.to(`user:${from}`).emit('messages_read', { by: userId, count: result.modifiedCount });
        }
      } catch (err) {
        console.error('mark_read failed:', err.message);
      }
    });

    // ---- Calls -------------------------------------------------------------
    socket.on('call:start', async ({ to, callType, offer, callId } = {}) => {
      try {
        if (!to || !offer || !callId) return;
        if (!(await canCall(userId, to))) {
          return socket.emit('call:failed', { reason: 'not_allowed', to });
        }
        if (activeCalls.has(String(to))) {
          return socket.emit('call:failed', { reason: 'busy', to });
        }
        if (activeCalls.has(userId)) {
          return socket.emit('call:failed', { reason: 'already_in_call', to });
        }

        activeCalls.set(userId, { peerId: String(to), callId, startedAt: Date.now() });
        activeCalls.set(String(to), { peerId: userId, callId, startedAt: Date.now() });

        io.to(`user:${to}`).emit('call:incoming', {
          from: socket.profile,
          callType: callType === 'video' ? 'video' : 'audio',
          offer,
          callId,
        });
        socket.emit('call:ringing', { to, callId });
      } catch (err) {
        console.error('call:start failed:', err.message);
      }
    });

    socket.on('call:accept', ({ to, answer, callId } = {}) => {
      if (!to || !answer) return;
      io.to(`user:${to}`).emit('call:accepted', { from: userId, answer, callId });
    });

    socket.on('call:reject', ({ to, callId } = {}) => {
      if (!to) return;
      endCallFor(userId);
      io.to(`user:${to}`).emit('call:rejected', { from: userId, callId, reason: 'declined' });
    });

    socket.on('call:signal', ({ to, candidate, callId } = {}) => {
      if (!to || !candidate) return;
      io.to(`user:${to}`).emit('call:signal', { from: userId, candidate, callId });
    });

    socket.on('call:end', ({ to, callId } = {}) => {
      if (!to) return;
      endCallFor(userId);
      io.to(`user:${to}`).emit('call:ended', { from: userId, callId, reason: 'hangup' });
    });

    socket.on('disconnect', async () => {
      const call = endCallFor(userId);
      if (call) {
        io.to(`user:${call.peerId}`).emit('call:ended', { from: userId, callId: call.callId, reason: 'disconnected' });
      }

      const remaining = (onlineUsers.get(userId) || 1) - 1;
      if (remaining <= 0) {
        onlineUsers.delete(userId);
        io.emit('user_status_changed', { userId, isOnline: false, lastSeen: new Date() });
        await User.updateOne(
          { _id: userId },
          { $set: { isOnline: false, lastSeen: new Date() } }
        ).catch(() => {});
      } else {
        onlineUsers.set(userId, remaining);
      }
    });
  });

  return io;
};

export const getIO = () => {
  if (!io) throw new Error('Socket.io has not been initialised');
  return io;
};

export const onlineUserIds = () => [...onlineUsers.keys()];
