import * as webpushNamespace from 'web-push';
import PushSubscription from '../models/PushSubscription.js';

// web-push is CommonJS, and Node exposes it differently depending on the
// version, so take whichever shape is present.
const webpush = webpushNamespace.default || webpushNamespace;

// Push needs a stable VAPID key pair. Without it the rest of the app keeps
// working and notifications are simply skipped.
let client;

const getClient = () => {
  if (client !== undefined) return client;

  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    client = null;
    return client;
  }

  const subject =
    process.env.VAPID_SUBJECT || process.env.APP_URL || 'mailto:no-reply@example.com';

  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    client = webpush;
  } catch (err) {
    console.error('Web Push keys are not usable:', err.message);
    client = null;
  }
  return client;
};

export const pushConfigured = () => Boolean(getClient());

export const publicVapidKey = () => (pushConfigured() ? process.env.VAPID_PUBLIC_KEY : '');

// Sends to every device the person registered. Never throws: a failed
// notification must not break a message send or a call.
export const sendPushToUser = async (userId, payload) => {
  const instance = getClient();
  if (!instance || !userId) return;

  let subscriptions;
  try {
    subscriptions = await PushSubscription.find({ user: userId }).lean();
  } catch {
    return;
  }
  if (!subscriptions.length) return;

  const body = JSON.stringify(payload);

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await instance.sendNotification(
          { endpoint: subscription.endpoint, keys: subscription.keys },
          body,
          { TTL: 60 * 60 * 12, urgency: payload.urgency || 'normal' }
        );
      } catch (err) {
        // 404/410 mean the browser dropped the subscription for good.
        if (err?.statusCode === 404 || err?.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: subscription._id }).catch(() => {});
        }
      }
    })
  );
};
