const mongoose = require('mongoose');

const VERIFICATION_STATES = ['NOT_SUBMITTED', 'PENDING', 'VERIFIED', 'REJECTED', 'REVOKED'];
const VERIFIED_BADGE_TEXT = 'Professional credentials reviewed by MediLink.';

const doctorProfileSchema = new mongoose.Schema(
  {
    doctorId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    professionalName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    photoUrl: {
      type: String,
      trim: true,
      default: '',
    },
    specialization: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    qualifications: {
      type: [String],
      default: [],
    },
    experienceYears: {
      type: Number,
      min: 0,
      max: 80,
      default: null,
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    languages: {
      type: [String],
      default: [],
    },
    registrationNumber: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
    },
    medicalCouncil: {
      type: String,
      trim: true,
      maxlength: 150,
      default: '',
    },
    registrationYear: {
      type: Number,
      min: 1950,
      max: 2100,
      default: null,
    },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATES,
      default: 'NOT_SUBMITTED',
      index: true,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    verifiedBadgeText: {
      type: String,
      default: '',
    },
    latestVerificationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DoctorVerification',
      default: null,
    },
    lastRejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('DoctorProfile', doctorProfileSchema);
module.exports.VERIFICATION_STATES = VERIFICATION_STATES;
module.exports.VERIFIED_BADGE_TEXT = VERIFIED_BADGE_TEXT;
