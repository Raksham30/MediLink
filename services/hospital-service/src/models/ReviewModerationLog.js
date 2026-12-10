const mongoose = require('mongoose');

const MODERATION_ACTIONS = ['HIDE_REVIEW', 'RESTORE_REVIEW', 'DISMISS_REPORT'];

const reviewModerationLogSchema = new mongoose.Schema(
  {
    reviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorReview',
      required: [true, 'Review ID is required'],
      index: true,
    },
    action: {
      type: String,
      enum: MODERATION_ACTIONS,
      required: [true, 'Moderation action is required'],
    },
    actorId: {
      type: String,
      required: [true, 'Actor ID is required'],
      trim: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: [500, 'Reason cannot exceed 500 characters'],
      default: '',
    },
    previousStatus: {
      type: String,
      required: true,
      trim: true,
    },
    nextStatus: {
      type: String,
      required: true,
      trim: true,
    },
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReviewReport',
      default: null,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

reviewModerationLogSchema.index({ timestamp: -1 });

// Enforce append-only audit log semantics
const blockMutation = function blockAuditMutation() {
  throw new Error('ReviewModerationLog is append-only and cannot be modified or deleted.');
};

reviewModerationLogSchema.pre('updateOne', blockMutation);
reviewModerationLogSchema.pre('updateMany', blockMutation);
reviewModerationLogSchema.pre('findOneAndUpdate', blockMutation);
reviewModerationLogSchema.pre('deleteOne', blockMutation);
reviewModerationLogSchema.pre('deleteMany', blockMutation);
reviewModerationLogSchema.pre('findOneAndDelete', blockMutation);

const ReviewModerationLog = mongoose.model(
  'ReviewModerationLog',
  reviewModerationLogSchema
);

module.exports = ReviewModerationLog;
module.exports.MODERATION_ACTIONS = MODERATION_ACTIONS;
