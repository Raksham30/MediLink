const mongoose = require('mongoose');

const isNonNegativeInt = {
  validator: (v) => Number.isInteger(v) && v >= 0,
  message: 'Count must be a non-negative integer',
};

const doctorRatingSummarySchema = new mongoose.Schema(
  {
    doctorId: {
      type: String,
      required: [true, 'Doctor ID is required'],
      trim: true,
    },
    ratingSum: {
      type: Number,
      default: 0,
      min: 0,
      validate: isNonNegativeInt,
    },
    totalReviews: {
      type: Number,
      default: 0,
      min: 0,
      validate: isNonNegativeInt,
    },
    // Null when totalReviews === 0 so "No reviews" is distinguishable from 0
    averageRating: {
      type: Number,
      default: null,
      min: 0,
      max: 5,
    },
    ratingDistribution: {
      1: { type: Number, default: 0, min: 0, validate: isNonNegativeInt },
      2: { type: Number, default: 0, min: 0, validate: isNonNegativeInt },
      3: { type: Number, default: 0, min: 0, validate: isNonNegativeInt },
      4: { type: Number, default: 0, min: 0, validate: isNonNegativeInt },
      5: { type: Number, default: 0, min: 0, validate: isNonNegativeInt },
    },
  },
  {
    timestamps: true,
  }
);

doctorRatingSummarySchema.index({ doctorId: 1 }, { unique: true });
doctorRatingSummarySchema.index({ averageRating: -1, totalReviews: -1 });

const DoctorRatingSummary = mongoose.model(
  'DoctorRatingSummary',
  doctorRatingSummarySchema
);

module.exports = DoctorRatingSummary;
