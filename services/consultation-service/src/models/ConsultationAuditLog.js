const mongoose = require('mongoose');

const consultationAuditLogSchema = new mongoose.Schema(
  {
    consultationId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    appointmentId: {
      type: String,
      required: true,
      trim: true,
    },
    actorId: {
      type: String,
      required: true,
      trim: true,
    },
    actorRole: {
      type: String,
      enum: ['doctor', 'patient', 'system', 'admin'],
      required: true,
    },
    action: {
      type: String,
      enum: [
        'CREATED',
        'CHECKED_IN',
        'DRAFT_SAVED',
        'FINALIZATION_STARTED',
        'COMPLETED',
        'PUBLISHED',
        'AMENDED',
        'RECORD_ACCESSED',
        'PDF_DOWNLOADED',
      ],
      required: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

consultationAuditLogSchema.index({ consultationId: 1, createdAt: -1 });

const ConsultationAuditLog = mongoose.model(
  'ConsultationAuditLog',
  consultationAuditLogSchema
);

module.exports = ConsultationAuditLog;
