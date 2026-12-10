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
        values: [
          'scheduled',
          'completed',
          'cancelled',
          'no_show',
          'no-show',
          'in_progress',
          'in-progress',
        ],
        message: 'Status must be scheduled, completed, cancelled, no_show, or in_progress',
      },
      default: 'scheduled',
    },
    completedAt: {
      type: Date,
      default: null,
    },
    consultationFinalized: {
      type: Boolean,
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
appointmentSchema.index({ bookedByUserId: 1, date: -1 });
appointmentSchema.index({ dependentId: 1, date: -1 });
appointmentSchema.index({ patientId: 1, status: 1, completedAt: -1, date: -1 });

// Automatically populate completedAt when an appointment is marked completed
appointmentSchema.pre('save', function setCompletedAtOnCompletion(next) {
  if (this.status === 'completed' && !this.completedAt) {
    this.completedAt = new Date();
  }
  next();
});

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
  { unique: true, partialFilterExpression: { status: 'scheduled' } }
);

const Appointment = mongoose.model('Appointment', appointmentSchema);

module.exports = Appointment;
