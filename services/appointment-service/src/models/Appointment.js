const mongoose = require('mongoose');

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
    date: {
      type: Date,
      required: [true, 'Appointment date is required'],
    },
    status: {
      type: String,
      enum: {
        values: ['scheduled', 'completed', 'cancelled'],
        message: 'Status must be scheduled, completed, or cancelled',
      },
      default: 'scheduled',
    },
    paymentStatus: {
      type: String,
      enum: {
        values: ['unpaid', 'pending', 'paid', 'refunded'],
        message: 'Payment status must be unpaid, pending, paid, or refunded',
      },
      default: 'pending',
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

// Concurrency control: prevent duplicate active bookings for the same doctor at the same datetime
appointmentSchema.index(
  { doctorId: 1, date: 1 },
  { unique: true, partialFilterExpression: { status: 'scheduled' } }
);

const Appointment = mongoose.model('Appointment', appointmentSchema);

module.exports = Appointment;
