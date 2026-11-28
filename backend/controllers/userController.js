import User from '../models/User.js';
import Message from '../models/Message.js';

// Escape user input so it is safe to use inside a RegExp
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/users?search=
// Returns other users (optionally filtered by name/email) together with the
// last message and unread count for each conversation.
export const getUsers = async (req, res) => {
  try {
    const me = req.user._id;
    const search = String(req.query.search || '').trim();

    const filter = { _id: { $ne: me } };
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: rx }, { email: rx }];
    }

    const users = await User.find(filter).select('name email').limit(50).lean();

    const [unread, last] = await Promise.all([
      // How many unread messages I have from each user
      Message.aggregate([
        { $match: { receiver: me, read: false } },
        { $group: { _id: '$sender', count: { $sum: 1 } } },
      ]),
      // Latest message in each of my conversations
      Message.aggregate([
        { $match: { $or: [{ sender: me }, { receiver: me }] } },
        { $sort: { createdAt: -1 } },
        {
          $group: {
            _id: { $cond: [{ $eq: ['$sender', me] }, '$receiver', '$sender'] },
            lastMessage: { $first: '$$ROOT' },
          },
        },
      ]),
    ]);

    const unreadMap = new Map(unread.map((u) => [String(u._id), u.count]));
    const lastMap = new Map(last.map((l) => [String(l._id), l.lastMessage]));

    const result = users
      .map((u) => ({
        ...u,
        unreadCount: unreadMap.get(String(u._id)) || 0,
        lastMessage: lastMap.get(String(u._id)) || null,
      }))
      // Conversations with recent messages first, then alphabetical
      .sort((a, b) => {
        const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
        const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
        if (ta !== tb) return tb - ta;
        return a.name.localeCompare(b.name);
      });

    res.json({ users: result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not load users' });
  }
};
