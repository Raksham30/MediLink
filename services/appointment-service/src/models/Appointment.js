const mongoose = require('mongoose');

const isSafeInteger = {
  validator: (v) => Number.isSafeInteger(v),
  message: 'Amount must be a safe integer in paise',
};

const appointmentSchema = new mongoose.Schema(
  {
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
    date: {
      type: Date,
      required: [true, 'Appointment date is required'],
    },
    status: {
      type: String,
      enum: {
        values: ['scheduled', 'in_progress', 'completed', 'cancelled', 'no_show'],
        message: 'Status must be scheduled, in_progress, completed, cancelled, or no_show',
      },
      default: 'scheduled',
    },
    consultationId: {
      type: String,
      trim: true,
      default: null,
    },
    checkedInAt: {
      type: Date,
      default: null,
    },
    checkedInBy: {
      type: String,
      trim: true,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    completedBy: {
      type: String,
      trim: true,
      default: null,
    },
    noShowAt: {
      type: Date,
      default: null,
    },
    noShowBy: {
      type: String,
      trim: true,
      default: null,
    },
    paymentStatus: {
      type: String,
      enum: {
        values: ['unpaid', 'pending', 'paid', 'refunded'],
        message: 'Payment status must be unpaid, pending, paid, or refunded',
      },
      default: 'pending',
    },
    amount: {
      type: Number,
      default: 0,
      min: 0,
      validate: isSafeInteger,
    },
    currency: {
      type: String,
      default: 'INR',
      enum: ['INR'],
    },
    feeSource: {
      type: String,
      enum: ['hospital', 'category', 'doctor', null],
      default: null,
    },
    paymentId: {
      type: String,
      trim: true,
      default: null,
    },
    razorpayOrderId: {
      type: String,
      trim: true,
      default: null,
    },
    razorpayPaymentId: {
      type: String,
      trim: true,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    // Cancellation tracking and notification integration fields
    cancellationReason: {
      type: String,
      trim: true,
      default: null,
    },
    cancelledBy: {
      type: String,
      trim: true,
      default: null,
    },
    cancelledByRole: {
      type: String,
      enum: ['patient', 'doctor', 'admin', null],
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationEvent: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for fast lookup by doctor or patient
appointmentSchema.index({ doctorId: 1, date: -1 });
appointmentSchema.index({ patientId: 1, date: -1 });

// Prevent duplicate appointments for the same paymentId
appointmentSchema.index(
  { paymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { paymentId: { $type: 'string' } },
  }
);

// Concurrency control: prevent duplicate active bookings for the same doctor at the same datetime
appointmentSchema.index(
  { doctorId: 1, date: 1 },
  { unique: true, partialFilterExpression: { status: { $in: ['scheduled', 'in_progress'] } } }
);

const Appointment = mongoose.model('Appointment', appointmentSchema);

module.exports = Appointment;
