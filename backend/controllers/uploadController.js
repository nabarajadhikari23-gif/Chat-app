import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { fileURLToPath } from 'url';
import User from '../models/User.js';
import { selfProfile } from './authController.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const uploadRoot = path.join(here, '..', 'uploads');
export const avatarDir = path.join(uploadRoot, 'avatars');
export const attachmentDir = path.join(uploadRoot, 'attachments');

for (const dir of [uploadRoot, avatarDir, attachmentDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const IMAGE_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

// Files stay in memory until the type is known, then get a random name.
const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!IMAGE_TYPES.has(file.mimetype)) {
      const err = new Error('Only JPG, PNG, WebP or GIF images are accepted');
      err.status = 400;
      return cb(err);
    }
    cb(null, true);
  },
});

export const avatarUploadMiddleware = imageUpload.single('avatar');
export const attachmentUploadMiddleware = imageUpload.single('file');

const writeImage = (dir, file) => {
  const ext = IMAGE_TYPES.get(file.mimetype) || '.jpg';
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
    const name = writeImage(avatarDir, req.file);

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
    const name = writeImage(attachmentDir, req.file);
    res.status(201).json({
      url: `/uploads/attachments/${name}`,
      filename: req.file.originalname.slice(0, 120),
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Could not upload the file' });
  }
};
