import mongoose from 'mongoose';

const reactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    emoji: { type: String, required: true, maxlength: 16 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    receiver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    // Encrypted at rest (see utils/security.js). Decrypted in the controller.
    text: { type: String, default: '' },

    read: { type: Boolean, default: false },
    readAt: { type: Date, default: null },

    // A message that arrived before the receiver accepted the conversation
    request: { type: Boolean, default: false },

    replyTo: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    reactions: { type: [reactionSchema], default: [] },

    type: { type: String, enum: ['text', 'image', 'file', 'audio', 'video', 'system'], default: 'text' },
    media: {
      url: String,
      filename: String,
      mimeType: String,
      size: Number,
      width: Number,
      height: Number,
      duration: Number,
    },

    edited: { type: Boolean, default: false },
    deleted: { type: Boolean, default: false },
    deletedAt: Date,
    // Users who hid this message for themselves only
    deletedFor: { type: [mongoose.Schema.Types.ObjectId], default: [] },
  },
  { timestamps: true }
);

messageSchema.index({ sender: 1, receiver: 1, createdAt: 1 });
messageSchema.index({ receiver: 1, read: 1 });
messageSchema.index({ replyTo: 1 });
messageSchema.index({ createdAt: -1 });

export default mongoose.model('Message', messageSchema);
