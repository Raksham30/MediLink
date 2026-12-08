const mongoose = require('mongoose');

const followUpReminderSchema = new mongoose.Schema(
  {
    consultationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Consultation',
      required: true,
    },
    appointmentId: {
      type: String,
      required: true,
      trim: true,
    },
    bookedByUserId: {
      type: String,
      required: true,
      trim: true,
    },
    patientType: {
      type: String,
      enum: ['SELF', 'DEPENDENT'],
      required: true,
      default: 'SELF',
    },
    dependentId: {
      type: String,
      trim: true,
      default: null,
    },
    patientName: {
      type: String,
      trim: true,
      default: '',
    },
    doctorId: {
      type: String,
      required: true,
      trim: true,
    },
    doctorName: {
      type: String,
      trim: true,
      default: '',
    },
    hospitalId: {
      type: String,
      required: true,
      trim: true,
    },
    hospitalName: {
      type: String,
      trim: true,
      default: '',
    },
    recommendedDate: {
      type: Date,
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['PENDING', 'BOOKED', 'DISMISSED'],
      default: 'PENDING',
    },
  },
  {
    timestamps: true,
  }
);

followUpReminderSchema.index({ consultationId: 1 }, { unique: true });
followUpReminderSchema.index({ bookedByUserId: 1, status: 1, recommendedDate: 1 });
followUpReminderSchema.index({ dependentId: 1, status: 1, recommendedDate: 1 });

const FollowUpReminder = mongoose.model('FollowUpReminder', followUpReminderSchema);

module.exports = FollowUpReminder;
