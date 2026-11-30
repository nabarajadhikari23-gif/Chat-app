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
import {
  attachmentUploadMiddleware,
  uploadAttachment,
  voiceUploadMiddleware,
  uploadVoice,
} from '../controllers/uploadController.js';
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

const uploadLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many uploads at once. Give it a second.' },
});

const reactLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many reactions at once. Give it a second.' },
});

router.post('/upload', uploadLimiter, attachmentUploadMiddleware, uploadAttachment);
router.post('/upload/voice', uploadLimiter, voiceUploadMiddleware, uploadVoice);
router.get('/:userId', getMessages);
router.post('/send/:userId', sendLimiter, sendMessage);
router.post('/:userId/read', markConversationRead);
router.patch('/:messageId', editMessage);
router.delete('/:messageId', deleteMessage);
router.post('/:messageId/react', reactLimiter, toggleReaction);

export default router;
