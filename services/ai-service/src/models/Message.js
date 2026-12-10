const mongoose = require('mongoose');
const { computeExpiresAt } = require('./Conversation');
const { URGENCY_LEVELS } = require('../prompts/healthAssistantPrompt');

const assessmentSummarySchema = new mongoose.Schema(
  {
    urgency: {
      type: String,
      enum: URGENCY_LEVELS,
      default: 'NEEDS_MORE_INFORMATION',
    },
    recommendedSpecializations: {
      type: [String],
      default: [],
    },
    recommendDoctor: {
      type: Boolean,
      default: false,
    },
    emergencyWarningDetected: {
      type: Boolean,
      default: false,
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    userId: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 4000,
    },
    assessment: {
      type: assessmentSummarySchema,
      default: undefined,
    },
    recommendationIds: {
      type: [String],
      default: [],
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => computeExpiresAt(),
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ userId: 1, conversationId: 1 });
messageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const Message = mongoose.model('Message', messageSchema);

module.exports = Message;
