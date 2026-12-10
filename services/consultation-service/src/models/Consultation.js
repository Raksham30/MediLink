const mongoose = require('mongoose');

const ATTACHMENT_CATEGORIES = [
  'Consultation Summary',
  'Assessment',
  'Diagnostic',
  'Advice',
  'Additional Prescription',
  'Referral Letter',
];

const prescriptionItemSchema = new mongoose.Schema(
  {
    medication: { type: String, required: true, trim: true },
    dosage: { type: String, trim: true, default: '' },
    frequency: { type: String, trim: true, default: '' },
    duration: { type: String, trim: true, default: '' },
    instructions: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const amendmentSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    reason: { type: String, required: true, trim: true },
    notes: { type: String, required: true, trim: true },
    additionalRemarks: { type: String, trim: true, default: '' },
    amendedBy: { type: String, required: true, trim: true },
    amendedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const consultationSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    bookedByUserId: {
      type: String,
      required: true,
      trim: true,
    },
    patientType: {
      type: String,
      enum: ['SELF', 'DEPENDENT'],
      required: true,
      default: 'SELF',
    },
    patientUserId: {
      type: String,
      trim: true,
      default: null,
    },
    dependentId: {
      type: String,
      trim: true,
      default: null,
    },
    patientSnapshot: {
      fullName: { type: String, trim: true, default: '' },
      dateOfBirth: { type: Date, default: null },
      gender: { type: String, trim: true, default: '' },
      relationship: { type: String, trim: true, default: '' },
    },
    doctorId: {
      type: String,
      required: true,
      trim: true,
    },
    doctorSnapshot: {
      name: { type: String, trim: true, default: '' },
      specialization: { type: String, trim: true, default: '' },
    },
    hospitalId: {
      type: String,
      required: true,
      trim: true,
    },
    hospitalSnapshot: {
      name: { type: String, trim: true, default: '' },
      address: { type: String, trim: true, default: '' },
    },
    symptoms: { type: String, trim: true, default: '' },
    assessment: { type: String, trim: true, default: '' },
    prescriptions: { type: [prescriptionItemSchema], default: [] },
    testsRecommended: { type: [String], default: [] },
    additionalRemarks: { type: String, trim: true, default: '' },
    followUp: {
      recommended: { type: Boolean, default: false },
      recommendedDate: { type: Date, default: null },
      notes: { type: String, trim: true, default: '' },
      dependentId: { type: String, trim: true, default: null },
    },
    sharedReportReferences: [
      {
        reportId: { type: String, required: true, trim: true },
        accessGrantId: { type: String, required: true, trim: true },
        _id: false,
      },
    ],
    attachments: [
      {
        reportId: { type: String, required: true, trim: true },
        title: { type: String, required: true, trim: true },
        category: { type: String, trim: true, default: 'Consultation Summary' },
        uploadedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    status: {
      type: String,
      enum: ['DRAFT', 'FINALIZED'],
      default: 'DRAFT',
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    amendments: { type: [amendmentSchema], default: [] },
    auditTrail: [
      {
        action: { type: String, required: true },
        actorUserId: { type: String, required: true },
        actorRole: { type: String, required: true },
        at: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    finalizedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
  }
);

consultationSchema.index({ bookedByUserId: 1, patientType: 1, createdAt: -1 });
consultationSchema.index({ dependentId: 1, status: 1, createdAt: -1 });
consultationSchema.index({ doctorId: 1, createdAt: -1 });

const Consultation = mongoose.model('Consultation', consultationSchema);

module.exports = Consultation;
module.exports.ATTACHMENT_CATEGORIES = ATTACHMENT_CATEGORIES;
