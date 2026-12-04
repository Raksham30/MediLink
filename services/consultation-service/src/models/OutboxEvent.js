const mongoose = require('mongoose');

const outboxEventSchema = new mongoose.Schema(
  {
    eventKey: {
      type: String,
      required: true,
      trim: true,
    },
    eventType: {
      type: String,
      enum: ['COMPLETE_APPOINTMENT', 'SEND_COMPLETION_NOTIFICATION', 'SEND_REVIEW_REQUEST'],
      required: true,
    },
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
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['PENDING', 'PROCESSED', 'FAILED'],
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
    lastError: {
      type: String,
      trim: true,
      default: null,
    },
    processedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

outboxEventSchema.index({ eventKey: 1 }, { unique: true });
outboxEventSchema.index({ status: 1, nextRetryAt: 1, createdAt: 1 });

const OutboxEvent = mongoose.model('OutboxEvent', outboxEventSchema);

module.exports = OutboxEvent;
