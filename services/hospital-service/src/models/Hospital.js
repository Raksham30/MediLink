const mongoose = require('mongoose');
const { syncCategoriesAndDepartments } = require('../utils/pricing');

const isSafeIntegerOrNull = {
  validator: (v) => v === null || v === undefined || Number.isSafeInteger(v),
  message: 'Consultation fee must be null or a safe integer in paise',
};

const isSafeInteger = {
  validator: (v) => Number.isSafeInteger(v),
  message: 'Consultation fee must be a safe integer in paise',
};

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      trim: true,
    },
    defaultFee: {
      type: Number,
      default: null,
      min: [0, 'Consultation fee cannot be negative'],
      validate: isSafeIntegerOrNull,
    },
  },
  { _id: true }
);

const doctorSchema = new mongoose.Schema(
  {
    doctorId: {
      type: String,
      required: [true, 'Doctor ID is required'],
    },
    name: {
      type: String,
      required: [true, 'Doctor name is required'],
      trim: true,
    },
    specialization: {
      type: String,
      default: 'General Medicine',
      trim: true,
    },
    consultationFee: {
      type: Number,
      default: null,
      min: [0, 'Consultation fee cannot be negative'],
      validate: isSafeIntegerOrNull,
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
      default: '',
    },
    languages: {
      type: [String],
      default: [],
    },
    registrationNumber: {
      type: String,
      trim: true,
      default: '',
    },
    schedule: {
      workingDays: { type: [String], default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] },
      startTime: { type: String, default: '09:00' },
      endTime: { type: String, default: '17:00' },
      breakStart: { type: String, default: '13:00' },
      breakEnd: { type: String, default: '14:00' },
    },
    slotDurationMinutes: {
      type: Number,
      enum: [15, 20, 30],
      default: 30,
    },
    demoRating: {
      type: Number,
      min: 0,
      max: 5,
      default: null,
    },
    isDemoRating: {
      type: Boolean,
      default: false,
    },
    isDemo: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    dataSource: {
      type: String,
      enum: ['REAL', 'SYNTHETIC'],
      default: 'REAL',
    },
    demoDatasetVersion: {
      type: String,
      trim: true,
      default: null,
    },
  },
  { _id: false }
);

const isValidAddress = {
  validator: (v) => v === null || v === undefined || typeof v === 'string' || (typeof v === 'object' && !Array.isArray(v)),
  message: 'Address must be a string or structured address object',
};

const hospitalSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Hospital name is required'],
      trim: true,
    },
    address: {
      type: mongoose.Schema.Types.Mixed,
      default: '',
      validate: isValidAddress,
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
      },
      coordinates: {
        type: [Number],
        validate: {
          validator: (coords) => {
            if (coords === undefined || coords === null) return true;
            if (!Array.isArray(coords) || coords.length !== 2) return false;
            const [lng, lat] = coords;
            if (typeof lng !== 'number' || typeof lat !== 'number') return false;
            if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
            if (lng === 0 && lat === 0) return false;
            return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
          },
          message: 'location.coordinates must be [lng, lat] within valid ranges and never [0, 0]',
        },
      },
    },
    cityId: {
      type: String,
      trim: true,
      default: null,
    },
    stateCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    type: {
      type: String,
      trim: true,
      default: 'General Hospital',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    operatingHours: {
      type: String,
      trim: true,
      default: 'Mon-Sat 08:00 AM - 08:00 PM',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
    },
    isDemo: {
      type: Boolean,
      default: false,
    },
    demoHospitalCode: {
      type: String,
      trim: true,
      default: null,
    },
    dataSource: {
      type: String,
      enum: ['REAL', 'SYNTHETIC'],
      default: 'REAL',
    },
    demoDatasetVersion: {
      type: String,
      trim: true,
      default: null,
    },
    adminId: {
      type: String,
      trim: true,
    },
    defaultFee: {
      type: Number,
      default: 200,
      min: [0, 'Default consultation fee cannot be negative'],
      required: true,
      validate: isSafeInteger,
    },
    departments: {
      type: [String],
      default: ['General Medicine', 'Cardiology', 'Pediatrics'],
    },
    categories: {
      type: [categorySchema],
      default: undefined,
    },
    doctors: [doctorSchema],
  },
  {
    timestamps: true,
  }
);

// ── Indexes ──────────────────────────────────────────────────
hospitalSchema.index(
  { location: '2dsphere' },
  { sparse: true }
);
hospitalSchema.index({ 'address.state': 1 });
hospitalSchema.index({ 'address.city': 1 });
hospitalSchema.index({ stateCode: 1 });
hospitalSchema.index({ cityId: 1 });
hospitalSchema.index({ isActive: 1 });
hospitalSchema.index({ isDemo: 1 });
hospitalSchema.index({ demoDatasetVersion: 1 });
hospitalSchema.index(
  { demoHospitalCode: 1 },
  { unique: true, partialFilterExpression: { demoHospitalCode: { $type: 'string' } } }
);

// Keep `categories` and `departments` synchronized before saving,
// while preserving all existing category fee overrides.
hospitalSchema.pre('save', function (next) {
  if (this.defaultFee === null || this.defaultFee === undefined) {
    this.defaultFee = 200;
  }
  syncCategoriesAndDepartments(this);
  next();
});

const Hospital = mongoose.model('Hospital', hospitalSchema);

module.exports = Hospital;
