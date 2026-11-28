import mongoose from 'mongoose';
import Message from '../models/Message.js';
import User from '../models/User.js';
import { getIO } from '../socket/socket.js';

// GET /api/messages/:userId  (conversation between me and :userId)
export const getMessages = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }
    const me = req.user._id;

    const messages = await Message.find({
      $or: [
        { sender: me, receiver: userId },
        { sender: userId, receiver: me },
      ],
    })
      .sort({ createdAt: 1 })
      .limit(500);

    // Opening the chat marks their messages to me as read
    await Message.updateMany({ sender: userId, receiver: me, read: false }, { read: true });

    res.json({ messages });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load messages' });
  }
};

// POST /api/messages/send/:userId
export const sendMessage = async (req, res) => {
  try {
    const { userId } = req.params;
    const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }
    if (String(req.user._id) === userId) {
      return res.status(400).json({ message: 'You cannot message yourself' });
    }
    if (!text) return res.status(400).json({ message: 'Message cannot be empty' });
    if (text.length > 2000) {
      return res.status(400).json({ message: 'Message is too long (max 2000 characters)' });
    }

    const receiver = await User.findById(userId).select('_id');
    if (!receiver) return res.status(404).json({ message: 'User not found' });

    const message = await Message.create({ sender: req.user._id, receiver: userId, text });

    // Deliver in real time to the receiver's personal Socket.io room
    getIO().to(`user:${userId}`).emit('newMessage', message);

    res.status(201).json({ message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not send message' });
  }
};
