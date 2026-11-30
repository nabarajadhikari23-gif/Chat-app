import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { fileURLToPath } from 'url';
import User from '../models/User.js';
import { selfProfile } from './authController.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const canWrite = (dir) => {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

// Some hosts run the app as a non-root user with a read-only or root-owned
// /app, so creating uploads/voices there throws EACCES. Try the folder given by
// UPLOAD_DIR, then the one next to the code, then the OS temp folder, instead of
// taking the whole server down at startup.
const pickUploadRoot = () => {
  const fallback = path.join(here, '..', 'uploads');
  const candidates = [process.env.UPLOAD_DIR, fallback, path.join(os.tmpdir(), 'chat-app-uploads')]
    .filter(Boolean)
    .map((dir) => path.resolve(dir));

  for (const dir of candidates) {
    if (canWrite(dir)) {
      if (dir !== path.resolve(fallback)) console.warn(`[uploads] storing media in ${dir}`);
      return dir;
    }
  }

  console.error('[uploads] no writable folder found; media uploads will fail');
  return candidates[0];
};

export const uploadRoot = pickUploadRoot();
export const avatarDir = path.join(uploadRoot, 'avatars');
export const attachmentDir = path.join(uploadRoot, 'attachments');
export const voiceDir = path.join(uploadRoot, 'voices');

for (const dir of [avatarDir, attachmentDir, voiceDir]) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    console.error(`[uploads] could not create ${dir}:`, err.message);
  }
}

// Every image format a phone camera can produce. Phones often hand over HEIC,
// which browsers cannot always decode on the other side, so the client
// converts what it can; anything else is still stored rather than rejected.
const IMAGE_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/pjpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/avif', '.avif'],
  ['image/heic', '.heic'],
  ['image/heif', '.heif'],
  ['image/heic-sequence', '.heic'],
  ['image/bmp', '.bmp'],
  ['image/tiff', '.tiff'],
]);

const AUDIO_TYPES = new Map([
  ['audio/webm', '.webm'],
  ['audio/ogg', '.ogg'],
  ['audio/mp4', '.m4a'],
  ['audio/x-m4a', '.m4a'],
  ['audio/m4a', '.m4a'],
  ['audio/mpeg', '.mp3'],
  ['audio/aac', '.aac'],
  ['audio/wav', '.wav'],
  ['audio/x-wav', '.wav'],
]);

// SVG is an image, but it can carry script, so it is never accepted.
const isAllowedImage = (mimetype) =>
  IMAGE_TYPES.has(mimetype) || (mimetype.startsWith('image/') && mimetype !== 'image/svg+xml');

const extensionFor = (file, table) => {
  const known = table.get(file.mimetype);
  if (known) return known;
  const fromName = path.extname(file.originalname || '').toLowerCase();
  if (/^\.[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  return '.bin';
};

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!isAllowedImage(file.mimetype)) {
      const err = new Error('Only picture files are accepted here');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

const voiceUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!AUDIO_TYPES.has(file.mimetype) && !file.mimetype.startsWith('audio/')) {
      const err = new Error('Only voice recordings are accepted here');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

export const avatarUploadMiddleware = imageUpload.single('avatar');
export const attachmentUploadMiddleware = imageUpload.single('file');
export const voiceUploadMiddleware = voiceUpload.single('file');

const writeFile = (dir, file, table) => {
  const ext = extensionFor(file, table);
  const name = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}${ext}`;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return name;
};

const removeIfInsideUploads = (relativeUrl) => {
  // only ever touch files this server created
  if (!relativeUrl || !relativeUrl.startsWith('/uploads/')) return;
  const target = path.join(uploadRoot, relativeUrl.replace(/^\/uploads\//, ''));
  if (!target.startsWith(uploadRoot)) return;
  fs.rm(target, { force: true }, () => {});
};

// POST /api/users/me/avatar
export const uploadAvatar = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Choose an image to upload' });

    const user = await User.findById(req.user._id);
    const previous = user.avatar;
    const name = writeFile(avatarDir, req.file, IMAGE_TYPES);

    user.avatar = `/uploads/avatars/${name}`;
    await user.save();
    removeIfInsideUploads(previous);

    res.json({ avatar: user.avatar, user: selfProfile(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not save the picture' });
  }
};

// DELETE /api/users/me/avatar
export const deleteAvatar = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    removeIfInsideUploads(user.avatar);
    user.avatar = '';
    await user.save();
    res.json({ user: selfProfile(user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not remove the picture' });
  }
};

// POST /api/messages/upload
export const uploadAttachment = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Choose a file to send' });
    const name = writeFile(attachmentDir, req.file, IMAGE_TYPES);
    res.status(201).json({
      url: `/uploads/attachments/${name}`,
      filename: (req.file.originalname || 'picture').slice(0, 120),
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not upload the file' });
  }
};

// POST /api/messages/upload/voice
export const uploadVoice = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No recording was received' });

    const duration = Math.min(600, Math.max(0, Number(req.body?.duration) || 0));
    const name = writeFile(voiceDir, req.file, AUDIO_TYPES);

    res.status(201).json({
      url: `/uploads/voices/${name}`,
      filename: (req.file.originalname || 'voice-message').slice(0, 120),
      mimeType: req.file.mimetype,
      size: req.file.size,
      duration,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not save the voice message' });
  }
};
