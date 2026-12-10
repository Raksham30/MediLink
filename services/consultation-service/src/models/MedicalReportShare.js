const mongoose = require('mongoose');

const medicalReportShareSchema = new mongoose.Schema(
  {
    reportId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MedicalReport',
      required: true,
    },
    ownerUserId: {
      type: String,
      required: true,
      trim: true,
    },
    patientType: {
      type: String,
      enum: ['SELF', 'DEPENDENT'],
      required: true,
    },
    dependentId: {
      type: String,
      trim: true,
      default: null,
    },
    appointmentId: {
      type: String,
      required: true,
      trim: true,
    },
    holdId: {
      type: String,
      trim: true,
      default: null,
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
    status: {
      type: String,
      enum: ['PENDING', 'ACTIVE', 'REVOKED', 'EXPIRED'],
      default: 'PENDING',
    },
    consentGivenAt: {
      type: Date,
      required: true,
    },
    activatedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

medicalReportShareSchema.index({ reportId: 1, appointmentId: 1 }, { unique: true });
medicalReportShareSchema.index({ appointmentId: 1, status: 1 });
medicalReportShareSchema.index({ ownerUserId: 1, status: 1 });
medicalReportShareSchema.index({ holdId: 1, status: 1 });

const MedicalReportShare = mongoose.model(
  'MedicalReportShare',
  medicalReportShareSchema
);

module.exports = MedicalReportShare;
