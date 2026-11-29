import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getMessages,
  sendMessage,
  editMessage,
  deleteMessage,
  toggleReaction,
  markConversationRead,
} from '../controllers/messageController.js';
import { attachmentUploadMiddleware, uploadAttachment } from '../controllers/uploadController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

const sendLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'You are sending messages very quickly. Give it a second.' },
});

router.use(protect);

router.post('/upload', attachmentUploadMiddleware, uploadAttachment);
router.get('/:userId', getMessages);
router.post('/send/:userId', sendLimiter, sendMessage);
router.post('/:userId/read', markConversationRead);
router.patch('/:messageId', editMessage);
router.delete('/:messageId', deleteMessage);
router.post('/:messageId/react', toggleReaction);

export default router;
