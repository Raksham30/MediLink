const mongoose = require('mongoose');

const followUpReminderSchema = new mongoose.Schema(
  {
    consultationId: {
      type: String,
      required: true,
      trim: true,
    },
    appointmentId: {
      type: String,
      required: true,
      trim: true,
    },
    patientId: {
      type: String,
      required: true,
      trim: true,
    },
    doctorId: {
      type: String,
      required: true,
      trim: true,
    },
    hospitalId: {
      type: String,
      required: true,
      trim: true,
    },
    revisitDate: {
      type: String,
      required: true,
      trim: true,
    },
    timezone: {
      type: String,
      required: true,
      default: 'Asia/Kolkata',
    },
    scheduledAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSING', 'SENT', 'FAILED', 'CANCELLED'],
      default: 'PENDING',
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    nextRetryAt: {
      type: Date,
      default: null,
    },
    lockedUntil: {
      type: Date,
      default: null,
    },
    notificationId: {
      type: String,
      trim: true,
      default: null,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
    },
    sentAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

followUpReminderSchema.index({ idempotencyKey: 1 }, { unique: true });
followUpReminderSchema.index({ status: 1, scheduledAt: 1, nextRetryAt: 1, lockedUntil: 1 });
followUpReminderSchema.index({ consultationId: 1 });
followUpReminderSchema.index({ patientId: 1, revisitDate: 1 });

const FollowUpReminder = mongoose.model('FollowUpReminder', followUpReminderSchema);

module.exports = FollowUpReminder;
