const mongoose = require('mongoose');

const MODERATION_REASONS = [
  'spam',
  'harassment',
  'personal-info',
  'malicious-link',
  'off-topic',
];

const REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'];

const reviewReportSchema = new mongoose.Schema(
  {
    reviewId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorReview',
      required: [true, 'Review ID is required'],
    },
    reporterId: {
      type: String,
      required: [true, 'Reporter ID is required'],
      trim: true,
    },
    reporterRole: {
      type: String,
      enum: ['patient', 'doctor', 'admin'],
      default: 'patient',
    },
    reason: {
      type: String,
      enum: {
        values: MODERATION_REASONS,
        message:
          'Reason must be one of: spam, harassment, personal-info, malicious-link, off-topic',
      },
      required: [true, 'Report reason is required'],
    },
    note: {
      type: String,
      trim: true,
      maxlength: [500, 'Report note cannot exceed 500 characters'],
      default: '',
    },
    status: {
      type: String,
      enum: REPORT_STATUSES,
      default: 'OPEN',
    },
    resolvedBy: {
      type: String,
      trim: true,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Enforce one report per user per review at the database level
reviewReportSchema.index({ reviewId: 1, reporterId: 1 }, { unique: true });
reviewReportSchema.index({ status: 1, createdAt: -1 });

const ReviewReport = mongoose.model('ReviewReport', reviewReportSchema);

module.exports = ReviewReport;
module.exports.MODERATION_REASONS = MODERATION_REASONS;
module.exports.REPORT_STATUSES = REPORT_STATUSES;
