import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import PushSubscription from '../models/PushSubscription.js';
import { protect } from '../middleware/authMiddleware.js';
import { publicVapidKey, pushConfigured } from '../utils/push.js';

const router = Router();

const subscribeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many notification registrations. Try again later.' },
});

router.use(protect);

// GET /api/push/public-key — the key the browser needs to subscribe
router.get('/public-key', (req, res) => {
  res.json({ publicKey: publicVapidKey(), enabled: pushConfigured() });
});

// POST /api/push/subscribe — body is a PushSubscription.toJSON()
router.post('/subscribe', subscribeLimiter, async (req, res) => {
  try {
    const { endpoint, keys } = req.body || {};
    const p256dh = keys?.p256dh;
    const auth = keys?.auth;

    if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000) {
      return res.status(400).json({ message: 'Invalid push endpoint' });
    }
    if (typeof p256dh !== 'string' || typeof auth !== 'string' || !p256dh || !auth) {
      return res.status(400).json({ message: 'Invalid push keys' });
    }

    await PushSubscription.findOneAndUpdate(
      { endpoint },
      {
        user: req.user._id,
        endpoint,
        keys: { p256dh: p256dh.slice(0, 200), auth: auth.slice(0, 100) },
        userAgent: (req.get('user-agent') || 'Unknown device').slice(0, 200),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not save the notification settings' });
  }
});

// POST /api/push/unsubscribe
router.post('/unsubscribe', async (req, res) => {
  try {
    const { endpoint } = req.body || {};
    if (typeof endpoint === 'string' && endpoint) {
      await PushSubscription.deleteOne({ endpoint, user: req.user._id });
    }
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not remove this device' });
  }
});

export default router;
