import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  getOverview,
  searchUsers,
  getMe,
  updateMe,
  getUser,
  verifyEmail,
  resendVerification,
  forgotPassword,
  verifyResetToken,
  resetPassword,
  changePassword,
  getSessions,
  revokeSession,
  revokeOtherSessions,
  sendPhoneCode,
  verifyPhone,
  deleteMe,
} from '../controllers/userController.js';
import {
  avatarUploadMiddleware,
  uploadAvatar,
  deleteAvatar,
} from '../controllers/uploadController.js';
import { protect } from '../middleware/authMiddleware.js';

const router = Router();

const searchLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Slow down a little, then search again.' },
});

const mailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many emails requested. Try again in a few minutes.' },
});

// Public: these two take a token from an email link
router.post('/verify-email', mailLimiter, verifyEmail);
router.post('/verify-reset-token', mailLimiter, verifyResetToken);
router.post('/reset-password', mailLimiter, resetPassword);
router.post('/forgot-password', mailLimiter, forgotPassword);
router.post('/resend-verification', mailLimiter, resendVerification);

router.use(protect);

router.get('/overview', getOverview);
router.get('/search', searchLimiter, searchUsers);
router.get('/me', getMe);
router.patch('/me', updateMe);
router.delete('/me', deleteMe);
router.post('/me/avatar', avatarUploadMiddleware, uploadAvatar);
router.delete('/me/avatar', deleteAvatar);

router.patch('/password', changePassword);

router.get('/sessions', getSessions);
router.post('/sessions/revoke-others', revokeOtherSessions);
router.delete('/sessions/:id', revokeSession);

router.post('/send-phone-code', sendPhoneCode);
router.post('/verify-phone', verifyPhone);

router.get('/:id', getUser);

export default router;
