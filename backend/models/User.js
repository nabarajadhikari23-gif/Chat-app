import mongoose from 'mongoose';
import crypto from 'crypto';
import { hashToken, randomToken } from '../utils/security.js';

const sessionSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, select: false },
    userAgent: { type: String, default: 'Unknown device' },
    ip: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
    lastActive: { type: Date, default: Date.now },
  },
  { _id: true }
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 50 },
    username: {
      type: String,
      unique: true,
      sparse: true,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9._]+$/,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    // Never returned by a query unless "+password" is requested
    password: { type: String, required: true, select: false },

    avatar: { type: String, default: '' },
    bio: { type: String, trim: true, maxlength: 160, default: '' },

    emailVerified: { type: Boolean, default: false },
    emailVerificationToken: { type: String, select: false },
    emailVerificationExpires: { type: Date, select: false },

    phone: { type: String, trim: true, default: '' },
    phoneVerified: { type: Boolean, default: false },
    phoneVerificationCode: { type: String, select: false },
    phoneVerificationExpires: { type: Date, select: false },

    passwordResetToken: { type: String, select: false },
    passwordResetExpires: { type: Date, select: false },

    isOnline: { type: Boolean, default: false },
    lastSeen: { type: Date, default: Date.now },

    settings: {
      theme: { type: String, enum: ['light', 'dark', 'system'], default: 'system' },
      notifications: { type: Boolean, default: true },
      showOnlineStatus: { type: Boolean, default: true },
      readReceipts: { type: Boolean, default: true },
      language: { type: String, default: 'en' },
    },

    loginAttempts: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },

    twoFactorEnabled: { type: Boolean, default: false },
    twoFactorSecret: { type: String, select: false },

    // Bumping this invalidates every issued JWT (password change, sign out everywhere)
    sessionVersion: { type: Number, default: 0 },

    activeSessions: { type: [sessionSchema], default: [] },
  },
  { timestamps: true }
);

userSchema.index({ isOnline: 1, lastSeen: -1 });
userSchema.index({ 'activeSessions.tokenHash': 1 });

userSchema.virtual('isLocked').get(function isLocked() {
  return !!(this.lockUntil && this.lockUntil > Date.now());
});

userSchema.methods.generateEmailVerificationToken = function generateEmailVerificationToken() {
  const token = randomToken();
  this.emailVerificationToken = hashToken(token);
  this.emailVerificationExpires = Date.now() + 24 * 60 * 60 * 1000;
  return token;
};

userSchema.methods.generatePasswordResetToken = function generatePasswordResetToken() {
  const token = randomToken();
  this.passwordResetToken = hashToken(token);
  this.passwordResetExpires = Date.now() + 60 * 60 * 1000;
  return token;
};

userSchema.methods.generatePhoneVerificationCode = function generatePhoneVerificationCode() {
  const code = crypto.randomInt(100000, 1000000).toString();
  this.phoneVerificationCode = hashToken(code);
  this.phoneVerificationExpires = Date.now() + 10 * 60 * 1000;
  return code;
};

userSchema.methods.incrementLoginAttempts = function incrementLoginAttempts() {
  if (this.lockUntil && this.lockUntil < Date.now()) {
    return this.updateOne({ $set: { loginAttempts: 1 }, $unset: { lockUntil: 1 } });
  }
  const updates = { $inc: { loginAttempts: 1 } };
  if (this.loginAttempts + 1 >= 5 && !this.isLocked) {
    updates.$set = { lockUntil: Date.now() + 30 * 60 * 1000 };
  }
  return this.updateOne(updates);
};

userSchema.methods.resetLoginAttempts = function resetLoginAttempts() {
  if (!this.loginAttempts && !this.lockUntil) return Promise.resolve();
  return this.updateOne({ $set: { loginAttempts: 0 }, $unset: { lockUntil: 1 } });
};

// Session writes are atomic: the token hash is never loaded into a document that
// is then saved, which would wipe the hashes of the other devices.
userSchema.methods.addSession = function addSession(token, userAgent, ip) {
  return this.updateOne({
    $push: {
      activeSessions: { $each: [{ tokenHash: hashToken(token), userAgent, ip }], $slice: -5 },
    },
  });
};

userSchema.methods.removeSessionById = function removeSessionById(sessionId) {
  return this.updateOne({ $pull: { activeSessions: { _id: sessionId } } });
};

userSchema.methods.clearOtherSessions = function clearOtherSessions(sessionId) {
  return this.updateOne({ $pull: { activeSessions: { _id: { $ne: sessionId } } } });
};

userSchema.methods.getSessionByToken = async function getSessionByToken(token) {
  const fresh = await this.constructor.findById(this._id).select('+activeSessions.tokenHash');
  return fresh?.activeSessions.find((s) => s.tokenHash === hashToken(token)) || null;
};

// Shape that is safe to hand to anyone else: no email, no phone, no security data.
userSchema.methods.publicProfile = function publicProfile() {
  const showStatus = this.settings?.showOnlineStatus !== false;
  return {
    _id: this._id,
    name: this.name,
    username: this.username || '',
    avatar: this.avatar || '',
    bio: this.bio || '',
    isOnline: showStatus ? !!this.isOnline : false,
    lastSeen: showStatus ? this.lastSeen : null,
    createdAt: this.createdAt,
  };
};

export default mongoose.model('User', userSchema);
