const mongoose = require('mongoose');

const REPORT_CATEGORIES = [
  'Blood Test',
  'Laboratory Report',
  'Radiology Report',
  'Prescription',
  'Discharge Summary',
  'Medical Certificate',
  'Previous Consultation',
  'Diagnostic Report',
  'Other',
];

const medicalReportSchema = new mongoose.Schema(
  {
    ownerUserId: {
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
    dependentId: {
      type: String,
      trim: true,
      default: null,
    },
    title: {
      type: String,
      required: [true, 'Report title is required'],
      trim: true,
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    category: {
      type: String,
      enum: REPORT_CATEGORIES,
      default: 'Other',
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
    },
    reportDate: {
      type: Date,
      default: null,
    },
    hospitalName: {
      type: String,
      trim: true,
      default: '',
      maxlength: [200, 'Hospital name cannot exceed 200 characters'],
    },
    doctorName: {
      type: String,
      trim: true,
      default: '',
      maxlength: [200, 'Doctor name cannot exceed 200 characters'],
    },
    source: {
      type: String,
      enum: ['PATIENT_UPLOAD', 'DOCTOR_UPLOAD'],
      default: 'PATIENT_UPLOAD',
    },
    isPublished: {
      type: Boolean,
      default: true,
    },
    consultationId: {
      type: String,
      trim: true,
      default: null,
    },
    appointmentId: {
      type: String,
      trim: true,
      default: null,
    },
    storage: {
      provider: {
        type: String,
        required: true,
        default: 'gridfs',
      },
      fileId: {
        type: String,
        required: true,
        trim: true,
      },
      originalFileName: {
        type: String,
        required: true,
        trim: true,
      },
      mimeType: {
        type: String,
        default: 'application/pdf',
      },
      fileSize: {
        type: Number,
        required: true,
        min: 1,
      },
      checksum: {
        type: String,
        required: true,
        trim: true,
      },
      pageCount: {
        type: Number,
        default: 1,
        min: 1,
      },
    },
    uploadedBy: {
      userId: { type: String, required: true, trim: true },
      role: { type: String, required: true, trim: true },
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'DELETED', 'QUARANTINED'],
      default: 'ACTIVE',
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    retentionPurgeAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

medicalReportSchema.index({ ownerUserId: 1 });
medicalReportSchema.index({ dependentId: 1 });
medicalReportSchema.index({ appointmentId: 1 });
medicalReportSchema.index({ consultationId: 1 });
medicalReportSchema.index({ reportDate: -1 });
medicalReportSchema.index({ createdAt: -1 });
medicalReportSchema.index({ status: 1 });
medicalReportSchema.index({ ownerUserId: 1, patientType: 1, dependentId: 1, status: 1 });

const MedicalReport = mongoose.model('MedicalReport', medicalReportSchema);

module.exports = MedicalReport;
module.exports.REPORT_CATEGORIES = REPORT_CATEGORIES;
