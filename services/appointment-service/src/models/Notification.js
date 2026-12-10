const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    recipientId: {
      type: String,
      required: [true, 'Recipient ID is required'],
      trim: true,
      index: true,
    },
    recipientRole: {
      type: String,
      enum: ['patient', 'doctor', 'admin'],
      default: 'patient',
      index: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: false,
      default: null,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'BOOKING_CONFIRMED',
        'NEW_APPOINTMENT_BOOKED',
        'APPOINTMENT_CANCELLED',
        'APPOINTMENT_REMINDER',
        'REVIEW_REQUEST',
        'FOLLOW_UP_RECOMMENDED',
        'CONSULTATION_REPORT_AVAILABLE',
        'DOCTOR_VERIFICATION_SUBMITTED',
        'DOCTOR_VERIFICATION_APPROVED',
        'DOCTOR_VERIFICATION_REJECTED',
        'DOCTOR_VERIFICATION_REVOKED',
      ],
      required: [true, 'Notification type is required'],
      index: true,
    },
    title: {
      type: String,
      required: [true, 'Notification title is required'],
      trim: true,
    },
    message: {
      type: String,
      required: [true, 'Notification message is required'],
      trim: true,
    },
    details: {
      patientId: { type: String, trim: true },
      patientName: { type: String, trim: true },
      doctorId: { type: String, trim: true },
      hospitalId: { type: String, trim: true },
      appointmentDate: { type: Date },
      formattedDate: { type: String, trim: true },
      issueDescription: { type: String, trim: true },
      cancellationReason: { type: String, trim: true },
      cancelledBy: { type: String, trim: true },
      cancelledByRole: { type: String, trim: true },
      cancelledAt: { type: Date },
      reminderWindowHours: { type: Number },
      appointmentId: { type: String, trim: true },
      completedAt: { type: Date },
      actionLabel: { type: String, trim: true },
      dependentId: { type: String, trim: true },
      patientType: { type: String, trim: true },
    },
    actionLabel: {
      type: String,
      trim: true,
      default: null,
    },
    actioned: {
      type: Boolean,
      default: false,
    },
    actionedAt: {
      type: Date,
      default: null,
    },
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
    suppressed: {
      type: Boolean,
      default: false,
    },
    deliveryChannels: {
      inApp: {
        status: {
          type: String,
          enum: ['pending', 'delivered', 'failed'],
          default: 'delivered',
        },
        deliveredAt: { type: Date, default: Date.now },
      },
      email: {
        status: {
          type: String,
          enum: ['pending', 'simulated_delivered', 'delivered', 'failed', 'disabled'],
          default: 'simulated_delivered',
        },
        recipientAddress: { type: String, default: null },
        sentAt: { type: Date, default: Date.now },
        attempts: { type: Number, default: 1 },
      },
      sms: {
        status: {
          type: String,
          enum: ['pending', 'simulated_delivered', 'delivered', 'failed', 'disabled'],
          default: 'simulated_delivered',
        },
        recipientPhone: { type: String, default: null },
        sentAt: { type: Date, default: Date.now },
        attempts: { type: Number, default: 1 },
      },
    },
    deduplicationKey: {
      type: String,
      required: [true, 'Deduplication key is required'],
      unique: true,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for high-frequency queries
notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, read: 1, createdAt: -1 });
notificationSchema.index({ appointmentId: 1, type: 1 });

const Notification = mongoose.model('Notification', notificationSchema);

module.exports = Notification;
