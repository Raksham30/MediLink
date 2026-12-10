const mongoose = require('mongoose');

const verificationDocumentSchema = new mongoose.Schema(
  {
    docId: { type: String, required: true },
    fileId: { type: String, required: true },
    originalFilename: { type: String, required: true, trim: true, maxlength: 255 },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true },
    docType: {
      type: String,
      enum: ['MEDICAL_REGISTRATION', 'DEGREE_CERTIFICATE', 'GOVERNMENT_ID', 'OTHER'],
      default: 'MEDICAL_REGISTRATION',
    },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const auditEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actorUserId: { type: String, required: true },
    actorRole: { type: String, required: true },
    reason: { type: String, default: '' },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const doctorVerificationSchema = new mongoose.Schema(
  {
    doctorId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED', 'REVOKED'],
      default: 'PENDING',
      index: true,
    },
    submittedSnapshot: {
      professionalName: { type: String, default: '' },
      specialization: { type: String, default: '' },
      qualifications: { type: [String], default: [] },
      experienceYears: { type: Number, default: null },
      registrationNumber: { type: String, default: '' },
      medicalCouncil: { type: String, default: '' },
      registrationYear: { type: Number, default: null },
    },
    documents: {
      type: [verificationDocumentSchema],
      default: [],
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    submittedAt: {
      type: Date,
      default: Date.now,
    },
    reviewedBy: {
      type: String,
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    decision: {
      type: String,
      enum: ['APPROVED', 'REJECTED', 'REVOKED', null],
      default: null,
    },
    decisionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    auditTrail: {
      type: [auditEntrySchema],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

doctorVerificationSchema.index({ doctorId: 1, createdAt: -1 });

module.exports = mongoose.model('DoctorVerification', doctorVerificationSchema);
