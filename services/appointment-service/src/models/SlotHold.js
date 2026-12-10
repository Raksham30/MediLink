const mongoose = require('mongoose');

const isSafeInteger = {
  validator: (v) => Number.isSafeInteger(v),
  message: 'Amount must be a safe integer in paise',
};

const slotHoldSchema = new mongoose.Schema(
  {
    doctorId: {
      type: String,
      required: [true, 'Doctor ID is required'],
      trim: true,
    },
    hospitalId: {
      type: String,
      required: [true, 'Hospital ID is required'],
      trim: true,
    },
    categoryId: {
      type: String,
      trim: true,
      default: '',
    },
    patientId: {
      type: String,
      required: [true, 'Patient ID is required'],
      trim: true,
    },
    bookedByUserId: {
      type: String,
      trim: true,
      default: null,
    },
    patientType: {
      type: String,
      enum: ['SELF', 'DEPENDENT'],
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
    paymentOwnerUserId: {
      type: String,
      trim: true,
      default: null,
    },
    patientSnapshot: {
      fullName: { type: String, trim: true, default: '' },
      phoneNumber: { type: String, trim: true, default: '' },
      dateOfBirth: { type: Date, default: null },
      gender: { type: String, trim: true, default: '' },
      relationship: { type: String, trim: true, default: '' },
    },
    patientName: {
      type: String,
      trim: true,
      default: '',
    },
    issueDescription: {
      type: String,
      trim: true,
      default: '',
    },
    pendingSharedReportIds: {
      type: [String],
      default: [],
    },
    shareConsentGivenAt: {
      type: Date,
      default: null,
    },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'pending', 'paid', 'refunded'],
      default: 'pending',
    },
    amount: {
      type: Number,
      required: true,
      min: [0, 'Consultation fee cannot be negative'],
      default: 200,
      validate: isSafeInteger,
    },
    currency: {
      type: String,
      default: 'INR',
      enum: ['INR'],
    },
    feeSource: {
      type: String,
      enum: ['hospital', 'category', 'doctor'],
      default: 'hospital',
    },
    priceLockedAt: {
      type: Date,
      default: Date.now,
    },
    date: {
      type: Date,
      required: [true, 'Slot date/time is required'],
    },
    expiresAt: {
      type: Date,
      required: [true, 'Hold expiration time is required'],
    },
    status: {
      type: String,
      enum: {
        values: ['held', 'confirmed', 'released', 'expired'],
        message: 'Status must be held, confirmed, released, or expired',
      },
      default: 'held',
    },
  },
  {
    timestamps: true,
  }
);

// Unique index on doctorId and date ensures at most one hold document per slot
slotHoldSchema.index({ doctorId: 1, date: 1 }, { unique: true });

// Index for lookups by patient and active expiration
slotHoldSchema.index({ patientId: 1, expiresAt: -1 });
slotHoldSchema.index({ bookedByUserId: 1, expiresAt: -1 });
slotHoldSchema.index({ dependentId: 1 });

const SlotHold = mongoose.model('SlotHold', slotHoldSchema);

module.exports = SlotHold;
