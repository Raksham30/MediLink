const mongoose = require('mongoose');

const DEFAULT_DISMISS_COOLDOWN_HOURS = 24;

function getDismissCooldownHours() {
  const parsed = Number(process.env.REVIEW_DISMISS_COOLDOWN_HOURS);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_DISMISS_COOLDOWN_HOURS;
}

function isDismissalActive(dismissal, now = new Date()) {
  if (!dismissal || !dismissal.dismissedAt) return false;
  const cooldownMs = getDismissCooldownHours() * 60 * 60 * 1000;
  return now.getTime() - new Date(dismissal.dismissedAt).getTime() < cooldownMs;
}

const reviewDismissalSchema = new mongoose.Schema(
  {
    patientId: {
      type: String,
      required: [true, 'Patient ID is required'],
      trim: true,
    },
    appointmentId: {
      type: String,
      required: [true, 'Appointment ID is required'],
      trim: true,
    },
    dismissedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

reviewDismissalSchema.index({ patientId: 1, appointmentId: 1 }, { unique: true });

const ReviewDismissal = mongoose.model('ReviewDismissal', reviewDismissalSchema);

module.exports = ReviewDismissal;
module.exports.DEFAULT_DISMISS_COOLDOWN_HOURS = DEFAULT_DISMISS_COOLDOWN_HOURS;
module.exports.getDismissCooldownHours = getDismissCooldownHours;
module.exports.isDismissalActive = isDismissalActive;
