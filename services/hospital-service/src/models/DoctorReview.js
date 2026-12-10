const mongoose = require('mongoose');

const REVIEW_STATUSES = ['PUBLISHED', 'HIDDEN', 'DELETED'];

function stripHtmlTags(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/<[^>]*>/g, '').trim();
}

const doctorReviewSchema = new mongoose.Schema(
  {
    doctorId: {
      type: String,
      required: [true, 'Doctor ID is required'],
      trim: true,
    },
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
    hospitalId: {
      type: String,
      required: [true, 'Hospital ID is required'],
      trim: true,
    },
    rating: {
      type: Number,
      required: [true, 'Rating is required'],
      min: [1, 'Rating must be between 1 and 5'],
      max: [5, 'Rating must be between 1 and 5'],
      validate: {
        validator: (v) => Number.isInteger(v),
        message: 'Rating must be an integer between 1 and 5',
      },
    },
    feedback: {
      type: String,
      default: '',
      trim: true,
      maxlength: [1000, 'Feedback cannot exceed 1000 characters'],
      set: stripHtmlTags,
    },
    reviewerSnapshot: {
      displayName: {
        type: String,
        required: [true, 'Reviewer display name is required'],
        trim: true,
        default: 'Patient',
      },
      avatarUrl: {
        type: String,
        trim: true,
        default: '',
      },
    },
    isVerifiedAppointment: {
      type: Boolean,
      required: true,
      default: true,
    },
    isCaregiverReview: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: {
        values: REVIEW_STATUSES,
        message: 'Status must be PUBLISHED, HIDDEN, or DELETED',
      },
      default: 'PUBLISHED',
    },
    version: {
      type: Number,
      default: 1,
      min: [1, 'Version must be at least 1'],
    },
    publicConsentAt: {
      type: Date,
      required: [true, 'Public visibility consent timestamp is required'],
    },
    publishedAt: {
      type: Date,
      default: Date.now,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    // Moderation metadata
    hiddenBy: {
      type: String,
      trim: true,
      default: null,
    },
    hiddenAt: {
      type: Date,
      default: null,
    },
    hiddenReason: {
      type: String,
      trim: true,
      maxlength: [500, 'Hidden reason cannot exceed 500 characters'],
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Database-level uniqueness: one logical review record per appointment
doctorReviewSchema.index({ appointmentId: 1 }, { unique: true });

// Public doctor reviews & filtering/sorting indexes
doctorReviewSchema.index({ doctorId: 1, status: 1, createdAt: -1 });
doctorReviewSchema.index({ doctorId: 1, status: 1, rating: -1 });

// Patient review history index
doctorReviewSchema.index({ patientId: 1, createdAt: -1 });

const DoctorReview = mongoose.model('DoctorReview', doctorReviewSchema);

module.exports = DoctorReview;
module.exports.REVIEW_STATUSES = REVIEW_STATUSES;
