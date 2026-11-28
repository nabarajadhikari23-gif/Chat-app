import { Server } from 'socket.io';
import { parse } from 'cookie';
import jwt from 'jsonwebtoken';
import Message from '../models/Message.js';

let io;
// userId -> number of open connections (a user may have several tabs open)
const onlineUsers = new Map();

export const initSocket = (server, allowedOrigins) => {
  io = new Server(server, {
    cors: { origin: allowedOrigins, credentials: true },
  });

  // Authenticate every socket using the same httpOnly cookie as the REST API
  io.use((socket, next) => {
    try {
      const cookies = parse(socket.handshake.headers.cookie || '');
      if (!cookies.token) return next(new Error('Not authenticated'));
      const decoded = jwt.verify(cookies.token, process.env.JWT_SECRET);
      socket.userId = String(decoded.id);
      next();
    } catch {
      next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.userId;

    // Personal room: lets us send events to one specific user
    socket.join(`user:${userId}`);

    // Online presence
    const count = onlineUsers.get(userId) || 0;
    onlineUsers.set(userId, count + 1);
    if (count === 0) socket.broadcast.emit('user_online', userId);
    socket.emit('online_users', [...onlineUsers.keys()]);

    // Typing indicator: relay to the other person
    socket.on('typing', ({ to } = {}) => {
      if (to) io.to(`user:${to}`).emit('typing', { from: userId });
    });
    socket.on('stop_typing', ({ to } = {}) => {
      if (to) io.to(`user:${to}`).emit('stop_typing', { from: userId });
    });

    // Marks messages as read when a message arrives in the chat that is open
    socket.on('mark_read', async ({ from } = {}) => {
      if (!from) return;
      try {
        await Message.updateMany({ sender: from, receiver: userId, read: false }, { read: true });
      } catch (err) {
        console.error('mark_read failed:', err.message);
      }
    });

    socket.on('disconnect', () => {
      const remaining = (onlineUsers.get(userId) || 1) - 1;
      if (remaining <= 0) {
        onlineUsers.delete(userId);
        io.emit('user_offline', userId);
      } else {
        onlineUsers.set(userId, remaining);
      }
    });
  });

  return io;
};

// Lets controllers emit events without a circular import
export const getIO = () => {
  if (!io) throw new Error('Socket.io has not been initialised');
  return io;
};
