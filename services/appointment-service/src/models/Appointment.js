const mongoose = require('mongoose');

const appointmentSchema = new mongoose.Schema(
  {
    patientId: {
      type: String,
      required: [true, 'Patient ID is required'],
      trim: true,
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
