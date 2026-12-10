const mongoose = require('mongoose');
const { getAiConfig } = require('../config/env');

function computeExpiresAt(retentionDays = getAiConfig().retentionDays) {
  return new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);
}

const conversationSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 100,
      default: 'New Health Chat',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => computeExpiresAt(),
    },
  },
  {
    timestamps: true,
  }
);

conversationSchema.index({ userId: 1, updatedAt: -1 });
conversationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Conversation = mongoose.model('Conversation', conversationSchema);

module.exports = Conversation;
module.exports.computeExpiresAt = computeExpiresAt;
