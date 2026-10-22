const mongoose = require('mongoose');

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
    patientId: {
      type: String,
      required: [true, 'Patient ID is required'],
      trim: true,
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
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'pending', 'paid', 'refunded'],
      default: 'pending',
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

const SlotHold = mongoose.model('SlotHold', slotHoldSchema);

module.exports = SlotHold;
