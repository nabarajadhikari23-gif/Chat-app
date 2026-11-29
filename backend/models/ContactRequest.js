import mongoose from 'mongoose';

// One row per pair of people. It doubles as the conversation state:
//   pending  -> someone asked to talk (the first message is the request note)
//   accepted -> both can chat and call
//   declined -> hidden until someone asks again
//   blocked  -> the blocked person can no longer reach the other one
const contactRequestSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['pending', 'accepted', 'declined', 'blocked'], default: 'pending' },
    message: { type: String, trim: true, maxlength: 200, default: '' },
    // How many messages were sent while the request was still pending (spam guard)
    pendingMessageCount: { type: Number, default: 0 },
    respondedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

contactRequestSchema.index({ from: 1, to: 1 }, { unique: true });
contactRequestSchema.index({ to: 1, status: 1 });
contactRequestSchema.index({ from: 1, status: 1 });

export default mongoose.model('ContactRequest', contactRequestSchema);
