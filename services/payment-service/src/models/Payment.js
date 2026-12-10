const mongoose = require('mongoose');

const isSafeInteger = {
  validator: (v) => Number.isSafeInteger(v),
  message: 'Monetary amount must be a safe integer in paise',
};

const paymentSchema = new mongoose.Schema(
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
    hospitalId: {
      type: String,
      required: [true, 'Hospital ID is required'],
      trim: true,
    },
    hospitalName: {
      type: String,
      trim: true,
      default: '',
    },
    categoryId: {
      type: String,
      trim: true,
      default: '',
    },
    doctorId: {
      type: String,
      required: [true, 'Doctor ID is required'],
      trim: true,
    },
    doctorName: {
      type: String,
      trim: true,
      default: '',
    },
    appointmentDate: {
      type: Date,
      default: null,
    },
    holdId: {
      type: String,
      required: [true, 'Hold ID is required'],
      trim: true,
    },
    appointmentId: {
      type: String,
      trim: true,
      default: null,
    },
    amount: {
      type: Number,
      required: [true, 'Payment amount in paise is required'],
      min: [0, 'Amount cannot be negative'],
      validate: isSafeInteger,
    },
    capturedAmount: {
      type: Number,
      default: 0,
      min: [0, 'Captured amount cannot be negative'],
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
      required: true,
    },
    receipt: {
      type: String,
      required: true,
      trim: true,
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
    status: {
      type: String,
      enum: [
        'created',
        'pending',
        'authorized',
        'captured',
        'failed',
        'expired',
        'refund_pending',
        'partially_refunded',
        'refunded',
      ],
      default: 'created',
    },
    bookingStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'confirmation_failed', 'refund_required'],
      default: 'pending',
    },
    refundStatus: {
      type: String,
      enum: ['none', 'pending', 'processed', 'failed'],
      default: 'none',
    },
    razorpayRefundId: {
      type: String,
      trim: true,
      default: null,
    },
    refundAmount: {
      type: Number,
      default: 0,
      min: 0,
      validate: isSafeInteger,
    },
    refundReason: {
      type: String,
      trim: true,
      default: null,
    },
    settlementStatus: {
      type: String,
      enum: ['unsettled', 'settled', 'not_applicable'],
      default: 'unsettled',
    },
    failureReason: {
      type: String,
      trim: true,
      default: null,
    },
    confirmationAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastConfirmationError: {
      type: String,
      trim: true,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    refundedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Nullable unique indexes via partialFilterExpression (handles null values safely)
paymentSchema.index(
  { razorpayOrderId: 1 },
  {
    unique: true,
    partialFilterExpression: { razorpayOrderId: { $type: 'string' } },
  }
);

paymentSchema.index(
  { razorpayPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: { razorpayPaymentId: { $type: 'string' } },
  }
);

paymentSchema.index(
  { razorpayRefundId: 1 },
  {
    unique: true,
    partialFilterExpression: { razorpayRefundId: { $type: 'string' } },
  }
);

// DB-backed concurrency control: at most one active order per holdId at any time
paymentSchema.index(
  { holdId: 1 },
  {
    unique: true,
    name: 'uniq_active_payment_per_hold',
    partialFilterExpression: {
      status: { $in: ['created', 'pending', 'authorized'] },
    },
  }
);

// Lookup & reporting indexes
paymentSchema.index({ holdId: 1, createdAt: -1 });
paymentSchema.index({ patientId: 1, createdAt: -1 });
paymentSchema.index({ hospitalId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, bookingStatus: 1 });
paymentSchema.index({ createdAt: -1 });

const Payment = mongoose.model('Payment', paymentSchema);

module.exports = Payment;
