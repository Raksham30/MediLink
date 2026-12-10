const mongoose = require('mongoose');

const AUDIT_ACTIONS = [
  'created',
  'activated',
  'viewed',
  'downloaded',
  'revoked',
  'expired',
  'deleted',
];

const medicalReportAuditLogSchema = new mongoose.Schema(
  {
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MedicalReport',
      required: true,
    },
    shareId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MedicalReportShare',
      default: null,
    },
    appointmentId: {
      type: String,
      trim: true,
      default: null,
    },
    actorUserId: {
      type: String,
      required: true,
      trim: true,
    },
    actorRole: {
      type: String,
      required: true,
      trim: true,
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
    },
    note: {
      type: String,
      trim: true,
      default: '',
      maxlength: 300,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

medicalReportAuditLogSchema.index({ reportId: 1, createdAt: -1 });
medicalReportAuditLogSchema.index({ appointmentId: 1, createdAt: -1 });

// Append-only enforcement
function blockMutation(next) {
  next(new Error('MedicalReportAuditLog is append-only and cannot be modified or deleted.'));
}

medicalReportAuditLogSchema.pre('updateOne', blockMutation);
medicalReportAuditLogSchema.pre('updateMany', blockMutation);
medicalReportAuditLogSchema.pre('findOneAndUpdate', blockMutation);
medicalReportAuditLogSchema.pre('deleteOne', blockMutation);
medicalReportAuditLogSchema.pre('deleteMany', blockMutation);
medicalReportAuditLogSchema.pre('findOneAndDelete', blockMutation);

const MedicalReportAuditLog = mongoose.model(
  'MedicalReportAuditLog',
  medicalReportAuditLogSchema
);

module.exports = MedicalReportAuditLog;
module.exports.AUDIT_ACTIONS = AUDIT_ACTIONS;
