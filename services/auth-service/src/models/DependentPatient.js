const mongoose = require('mongoose');

const RELATIONSHIPS = [
  'Father',
  'Mother',
  'Brother',
  'Sister',
  'Spouse',
  'Son',
  'Daughter',
  'Friend',
  'Grandparent',
  'Other',
];

const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say', ''];

const dependentPatientSchema = new mongoose.Schema(
  {
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Owner user ID is required'],
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      maxlength: [120, 'Full name cannot exceed 120 characters'],
    },
    relationship: {
      type: String,
      required: [true, 'Relationship is required'],
      enum: {
        values: RELATIONSHIPS,
        message: `Relationship must be one of: ${RELATIONSHIPS.join(', ')}`,
      },
    },
    phoneNumber: {
      type: String,
      required: [true, 'Contact phone number is required'],
      trim: true,
      maxlength: [30, 'Phone number cannot exceed 30 characters'],
    },
    dateOfBirth: {
      type: Date,
      default: null,
    },
    gender: {
      type: String,
      enum: GENDERS,
      default: '',
    },
    emergencyContact: {
      name: {
        type: String,
        trim: true,
        default: '',
        maxlength: [120, 'Emergency contact name cannot exceed 120 characters'],
      },
      phoneNumber: {
        type: String,
        trim: true,
        default: '',
        maxlength: [30, 'Emergency contact phone cannot exceed 30 characters'],
      },
    },
    authorization: {
      confirmedAt: {
        type: Date,
        required: [true, 'Authorization confirmation timestamp is required'],
      },
      authorizationType: {
        type: String,
        default: 'OWNER_BOOKING_CONSENT',
        trim: true,
      },
      status: {
        type: String,
        enum: ['CONFIRMED', 'REVOKED'],
        default: 'CONFIRMED',
      },
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

dependentPatientSchema.index({ ownerUserId: 1 });
dependentPatientSchema.index({ ownerUserId: 1, status: 1 });
dependentPatientSchema.index({ createdAt: -1 });

const DependentPatient = mongoose.model('DependentPatient', dependentPatientSchema);

module.exports = DependentPatient;
module.exports.RELATIONSHIPS = RELATIONSHIPS;
module.exports.GENDERS = GENDERS;
