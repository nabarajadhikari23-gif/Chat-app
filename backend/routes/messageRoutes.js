import { Router } from 'express';
import { getMessages, sendMessage } from '../controllers/messageController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

router.get('/:userId', protect, getMessages);
router.post('/send/:userId', protect, sendMessage);

export default router;
