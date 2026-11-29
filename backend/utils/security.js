import crypto from 'crypto';

// Message bodies are encrypted at rest with AES-256-GCM before they reach MongoDB.
// The key is derived from MESSAGE_ENCRYPTION_KEY, falling back to JWT_SECRET so an
// existing deployment keeps working. Rotating either key makes old messages unreadable,
// so treat them as permanent secrets.
const keySource = () => {
  const secret = process.env.MESSAGE_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!secret) throw new Error('MESSAGE_ENCRYPTION_KEY (or JWT_SECRET) must be set');
  return secret;
};

let cachedKey = null;
let cachedSource = null;

const encryptionKey = () => {
  const source = keySource();
  if (!cachedKey || cachedSource !== source) {
    cachedKey = crypto.createHash('sha256').update(`chat-app:message:v1:${source}`).digest();
    cachedSource = source;
  }
  return cachedKey;
};

const PREFIX = 'v1.';

export const encryptText = (plain) => {
  if (plain === undefined || plain === null || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, ciphertext]).toString('base64');
};

export const decryptText = (stored) => {
  if (!stored) return '';
  // Rows written before encryption was enabled are still plain text.
  if (!stored.startsWith(PREFIX)) return stored;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    return 'This message could not be decrypted.';
  }
};

export const randomToken = () => crypto.randomBytes(32).toString('hex');

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Compares two strings without leaking timing information
export const safeEqual = (a = '', b = '') => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
};
