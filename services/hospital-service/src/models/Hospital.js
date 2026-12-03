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
  },
  { _id: false }
);

const hospitalSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Hospital name is required'],
      trim: true,
    },
    address: {
      type: String,
      trim: true,
      default: '',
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
