import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { protect } from '../middleware/authMiddleware.js';
import { requireAdmin } from '../middleware/adminMiddleware.js';
import { selfProfile } from '../controllers/authController.js';
import {
  createUser,
  deleteConversation,
  deleteMessage,
  deleteUser,
  getOverview,
  getUserDetail,
  listConversations,
  listMessages,
  listUsers,
  setPassword,
  signOutUser,
  unlockUser,
  updateUser,
} from '../controllers/adminController.js';

const router = Router();

// Every endpoint below is a privileged action, so the whole router is rate limited
// and then requires a signed-in account whose email is in ADMIN_EMAILS.
const adminLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 240,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Slow down for a moment.' },
});

router.use(adminLimiter, protect, requireAdmin);

router.get('/me', (req, res) => res.json({ user: selfProfile(req.user), admin: true }));

router.get('/overview', getOverview);

router.get('/users', listUsers);
router.get('/users/:id', getUserDetail);
router.post('/users', createUser);
router.patch('/users/:id', updateUser);
router.post('/users/:id/password', setPassword);
router.post('/users/:id/unlock', unlockUser);
router.post('/users/:id/sign-out', signOutUser);
router.delete('/users/:id', deleteUser);

router.get('/conversations', listConversations);
router.delete('/conversations/:id', deleteConversation);

router.get('/messages', listMessages);
router.delete('/messages/:id', deleteMessage);

export default router;
