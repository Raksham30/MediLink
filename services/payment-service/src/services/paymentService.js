const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const WebhookEvent = require('../models/WebhookEvent');
const razorpayService = require('./razorpayService');
const appointmentClient = require('./appointmentClient');
const hospitalClient = require('./hospitalClient');
const { verifyPaymentSignature } = require('../utils/signatureVerification');
const { AppError } = require('../middleware/errorHandler');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const NON_DOWNGRADABLE_PAYMENT_STATUSES = new Set([
  'captured',
  'refund_pending',
  'partially_refunded',
  'refunded',
]);

/**
 * Strips internal/sensitive fields before returning Payment data to clients.
 */
function sanitizePayment(doc) {
  if (!doc) return null;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    _id: obj._id,
    paymentId: String(obj._id),
    patientId: obj.patientId,
    patientName: obj.patientName,
    hospitalId: obj.hospitalId,
    hospitalName: obj.hospitalName,
    categoryId: obj.categoryId,
    doctorId: obj.doctorId,
    doctorName: obj.doctorName,
    appointmentDate: obj.appointmentDate,
    holdId: obj.holdId,
    appointmentId: obj.appointmentId,
    amount: obj.amount,
    capturedAmount: obj.capturedAmount,
    currency: obj.currency,
    feeSource: obj.feeSource,
    receipt: obj.receipt,
    razorpayOrderId: obj.razorpayOrderId,
    razorpayPaymentId: obj.razorpayPaymentId,
    status: obj.status,
    bookingStatus: obj.bookingStatus,
    refundStatus: obj.refundStatus,
    razorpayRefundId: obj.razorpayRefundId,
    refundAmount: obj.refundAmount,
    refundReason: obj.refundReason,
    settlementStatus: obj.settlementStatus,
    failureReason: obj.failureReason,
    paidAt: obj.paidAt,
    refundedAt: obj.refundedAt,
    expiresAt: obj.expiresAt,
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt,
  };
}

/**
 * Waits briefly if a concurrent request is mid-way creating a Razorpay order
 * for the same holdId, returning the active Payment once its razorpayOrderId is set.
 */
async function waitForActiveOrder(holdId) {
  for (let i = 0; i < 10; i++) {
    const existing = await Payment.findOne({
      holdId,
      status: { $in: ['created', 'pending', 'authorized'] },
    }).sort({ createdAt: -1 });

    if (!existing) return null;
    if (existing.razorpayOrderId) return existing;
    await sleep(200);
  }
  return null;
}

/**
 * Creates or reuses an active Razorpay order for a validated slot hold.
 * Uses DB partial unique index `uniq_active_payment_per_hold` for concurrency safety.
 */
async function createOrReuseOrder({ holdId, patientId }) {
  if (!holdId) {
    throw new AppError('holdId is required', 400);
  }

  // 1. Fetch authoritative SlotHold from Appointment Service
  const hold = await appointmentClient.getHold(holdId);
  if (!hold) {
    throw new AppError('Slot hold not found', 404);
  }

  // 2. Verify ownership
  if (String(hold.patientId) !== String(patientId)) {
    throw new AppError('Forbidden: This slot hold does not belong to your account.', 403);
  }

  // 3. Verify hold status & expiration
  const now = new Date();
  if (hold.status === 'confirmed') {
    throw new AppError('This slot hold has already been confirmed.', 409, 'HOLD_ALREADY_CONFIRMED');
  }
  if (hold.status === 'released') {
    throw new AppError('This slot hold has been released. Please select a slot again.', 410, 'HOLD_RELEASED');
  }
  if (hold.status !== 'held' || new Date(hold.expiresAt).getTime() <= now.getTime()) {
    throw new AppError(
      'Your slot hold has expired. Please select an available slot again.',
      410,
      'HOLD_EXPIRED'
    );
  }

  // 4. Verify locked amount from hold (never from frontend)
  const lockedAmount = hold.amount;
  const currency = hold.currency || 'INR';
  const feeSource = hold.feeSource || 'hospital';

  if (!Number.isSafeInteger(lockedAmount) || lockedAmount < 0) {
    throw new AppError('Invalid locked consultation fee on hold.', 400);
  }
  if (lockedAmount === 0) {
    throw new AppError(
      'This consultation is free (₹0.00). No Razorpay order is required.',
      400,
      'FREE_CONSULTATION'
    );
  }
  if (lockedAmount < 100) {
    throw new AppError(
      'Consultation amount is below the Razorpay minimum of ₹1.00 (100 paise).',
      400
    );
  }

  // 5. Validate hospital & doctor references (do NOT overwrite locked price)
  const hospitalInfo = await hospitalClient.validateDoctorAndHospital({
    hospitalId: hold.hospitalId,
    categoryId: hold.categoryId,
    doctorId: hold.doctorId,
  });

  // 5b. Demo booking safeguard: block demo hospital payments on live Razorpay or production without DEMO_DATASET_ENABLED=true
  const keyId = process.env.RAZORPAY_KEY_ID || '';
  const isLiveRazorpay = keyId.startsWith('rzp_live_');
  const isProdWithoutDemo =
    (process.env.NODE_ENV || 'development').toLowerCase() === 'production' &&
    process.env.DEMO_DATASET_ENABLED !== 'true';
  if (hospitalInfo?.isDemo && (isLiveRazorpay || isProdWithoutDemo)) {
    throw new AppError(
      'Demo hospital bookings cannot be processed with live payment credentials or in production mode.',
      403,
      'DEMO_BOOKING_BLOCKED'
    );
  }

  // 6. Ensure no completed/captured payment already exists for this hold
  const completedPayment = await Payment.findOne({
    holdId: String(holdId),
    status: { $in: ['captured', 'refund_pending', 'partially_refunded', 'refunded'] },
  });
  if (completedPayment) {
    throw new AppError(
      'Payment has already been captured for this slot hold.',
      409,
      'PAYMENT_ALREADY_CAPTURED'
    );
  }

  // 7. Check for an existing reusable active order
  const existingActive = await Payment.findOne({
    holdId: String(holdId),
    status: { $in: ['created', 'pending', 'authorized'] },
  });

  if (existingActive) {
    if (existingActive.razorpayOrderId && existingActive.amount === lockedAmount) {
      return {
        payment: sanitizePayment(existingActive),
        razorpayOrderId: existingActive.razorpayOrderId,
        razorpayKeyId: razorpayService.getKeyId(),
        amount: existingActive.amount,
        currency: existingActive.currency,
        expiresAt: hold.expiresAt,
        reused: true,
      };
    }

    if (!existingActive.razorpayOrderId && existingActive.status === 'created') {
      const settledActive = await waitForActiveOrder(String(holdId));
      if (settledActive && settledActive.razorpayOrderId) {
        return {
          payment: sanitizePayment(settledActive),
          razorpayOrderId: settledActive.razorpayOrderId,
          razorpayKeyId: razorpayService.getKeyId(),
          amount: settledActive.amount,
          currency: settledActive.currency,
          expiresAt: hold.expiresAt,
          reused: true,
        };
      }
      throw new AppError(
        'A payment order is currently being created for this hold. Please retry shortly.',
        409,
        'ORDER_CREATION_IN_PROGRESS'
      );
    }
  }

  // 8. Reserve active payment slot atomically via DB unique partial index
  const paymentObjectId = new mongoose.Types.ObjectId();
  const receipt = `rcpt_${paymentObjectId.toString()}`; // 29 chars (<= 40 char Razorpay limit)

  let paymentDoc;
  try {
    paymentDoc = await Payment.create({
      _id: paymentObjectId,
      patientId: String(patientId),
      patientName: hold.patientName || '',
      hospitalId: String(hold.hospitalId),
      hospitalName: hospitalInfo?.hospitalName || '',
      categoryId: hold.categoryId || hospitalInfo?.categoryName || '',
      doctorId: String(hold.doctorId),
      doctorName: hospitalInfo?.doctorName || '',
      appointmentDate: hold.date,
      holdId: String(holdId),
      amount: lockedAmount,
      currency,
      feeSource,
      receipt,
      status: 'created',
      bookingStatus: 'pending',
      settlementStatus: 'unsettled',
      expiresAt: hold.expiresAt,
    });
  } catch (createErr) {
    if (createErr.code === 11000) {
      const concurrent = await waitForActiveOrder(String(holdId));
      if (concurrent && concurrent.razorpayOrderId) {
        return {
          payment: sanitizePayment(concurrent),
          razorpayOrderId: concurrent.razorpayOrderId,
          razorpayKeyId: razorpayService.getKeyId(),
          amount: concurrent.amount,
          currency: concurrent.currency,
          expiresAt: hold.expiresAt,
          reused: true,
        };
      }
      throw new AppError(
        'An active payment order already exists or is being initialized for this hold.',
        409,
        'CONCURRENT_ORDER_CONFLICT'
      );
    }
    throw createErr;
  }

  // 9. Create Razorpay Order (without any sensitive patient medical details in notes)
  let rpOrder = null;
  try {
    rpOrder = await razorpayService.createOrder({
      amount: lockedAmount,
      currency,
      receipt,
      notes: {
        holdId: String(holdId),
        hospitalId: String(hold.hospitalId),
        doctorId: String(hold.doctorId),
      },
    });
  } catch (rpErr) {
    // Uncertain timeout/network outcome reconciliation: check if order was created with this receipt
    try {
      const found = await razorpayService.findOrderByReceipt(receipt);
      if (found && found.id && Number(found.amount) === lockedAmount && found.currency === currency) {
        rpOrder = found;
      }
    } catch {
      // ignore secondary lookup error
    }

    if (!rpOrder) {
      await Payment.findByIdAndUpdate(paymentDoc._id, {
        $set: {
          status: 'failed',
          failureReason: rpErr.message || 'Razorpay order creation failed',
        },
      });
      throw new AppError(
        rpErr.code === 'RAZORPAY_NOT_CONFIGURED'
          ? rpErr.message
          : 'Unable to initialize payment order with Razorpay. Please try again.',
        rpErr.statusCode || 502,
        rpErr.code || 'RAZORPAY_ORDER_FAILED'
      );
    }
  }

  // 10. Persist Razorpay Order ID and transition to 'pending'
  const updated = await Payment.findByIdAndUpdate(
    paymentDoc._id,
    {
      $set: {
        razorpayOrderId: rpOrder.id,
        status: 'pending',
      },
    },
    { new: true }
  );

  return {
    payment: sanitizePayment(updated),
    razorpayOrderId: updated.razorpayOrderId,
    razorpayKeyId: razorpayService.getKeyId(),
    amount: updated.amount,
    currency: updated.currency,
    expiresAt: hold.expiresAt,
    reused: false,
  };
}

/**
 * Initiates a full Razorpay refund idempotently when a captured payment
 * cannot be backed by an appointment confirmation (e.g. late payment on taken slot).
 */
async function initiateRefundForPayment(paymentOrId, reason = 'Slot unavailable after capture') {
  const paymentId = typeof paymentOrId === 'object' ? paymentOrId._id : paymentOrId;

  // Atomically acquire refund lock
  const locked = await Payment.findOneAndUpdate(
    {
      _id: paymentId,
      status: { $in: ['captured', 'refund_pending'] },
      refundStatus: { $in: ['none', 'failed'] },
      razorpayPaymentId: { $type: 'string' },
    },
    {
      $set: {
        status: 'refund_pending',
        refundStatus: 'pending',
        refundReason: reason,
      },
    },
    { new: true }
  );

  if (!locked) {
    return Payment.findById(paymentId);
  }

  const refundAmount = locked.capturedAmount || locked.amount;

  try {
    const rpRefund = await razorpayService.refundPayment(locked.razorpayPaymentId, {
      amount: refundAmount,
      notes: {
        holdId: String(locked.holdId),
        hospitalId: String(locked.hospitalId),
        reason: String(reason).slice(0, 120),
      },
    });

    const isProcessed = rpRefund.status === 'processed';
    const updated = await Payment.findByIdAndUpdate(
      locked._id,
      {
        $set: {
          razorpayRefundId: rpRefund.id,
          refundAmount: Number(rpRefund.amount || refundAmount),
          refundStatus: isProcessed ? 'processed' : 'pending',
          status: isProcessed ? 'refunded' : 'refund_pending',
          settlementStatus: isProcessed ? 'not_applicable' : locked.settlementStatus,
          refundedAt: isProcessed ? new Date() : null,
        },
      },
      { new: true }
    );
    return updated;
  } catch (refundErr) {
    const updated = await Payment.findByIdAndUpdate(
      locked._id,
      {
        $set: {
          status: 'captured',
          refundStatus: 'failed',
          lastConfirmationError: `Refund attempt failed: ${refundErr.message}`,
        },
      },
      { new: true }
    );
    return updated;
  }
}

/**
 * Idempotent payment finalization shared by frontend verification, webhooks, and recovery.
 */
async function finalizeCapturedPayment(paymentDoc, rpPaymentEntity) {
  const rpPaymentId = rpPaymentEntity?.id || paymentDoc.razorpayPaymentId;
  const capturedAmt = Number(rpPaymentEntity?.amount ?? paymentDoc.amount);

  if (capturedAmt !== paymentDoc.amount) {
    throw new AppError('Captured amount mismatch against locked fee.', 400, 'AMOUNT_MISMATCH');
  }
  if (rpPaymentEntity?.currency && rpPaymentEntity.currency !== paymentDoc.currency) {
    throw new AppError('Payment currency mismatch.', 400, 'CURRENCY_MISMATCH');
  }

  // Update payment status to 'captured' only if it hasn't moved into a refund state
  const capturedPayment = await Payment.findOneAndUpdate(
    {
      _id: paymentDoc._id,
      status: { $nin: ['refund_pending', 'partially_refunded', 'refunded'] },
    },
    {
      $set: {
        status: 'captured',
        capturedAmount: capturedAmt,
        razorpayPaymentId: rpPaymentId,
        paidAt: paymentDoc.paidAt || new Date(),
        settlementStatus: paymentDoc.settlementStatus === 'settled' ? 'settled' : 'unsettled',
        failureReason: null,
      },
    },
    { new: true }
  );

  const current = capturedPayment || (await Payment.findById(paymentDoc._id));

  // Already confirmed -> idempotent return
  if (current.bookingStatus === 'confirmed' && current.appointmentId) {
    return {
      payment: current,
      appointment: { _id: current.appointmentId },
      alreadyConfirmed: true,
    };
  }

  // Already marked refund_required -> ensure refund is processed/queued
  if (current.bookingStatus === 'refund_required') {
    if (current.refundStatus === 'none' || current.refundStatus === 'failed') {
      const refunded = await initiateRefundForPayment(
        current,
        current.refundReason || 'Slot unavailable after payment capture'
      );
      return { payment: refunded, appointment: null };
    }
    return { payment: current, appointment: null };
  }

  // Confirm appointment in Appointment Service via authenticated internal API
  try {
    const confirmRes = await appointmentClient.confirmPayment({
      holdId: current.holdId,
      paymentId: current._id.toString(),
      razorpayOrderId: current.razorpayOrderId,
      razorpayPaymentId: current.razorpayPaymentId,
      amount: current.amount,
      currency: current.currency,
    });

    const appointment = confirmRes.data;
    const confirmedPayment = await Payment.findByIdAndUpdate(
      current._id,
      {
        $set: {
          bookingStatus: 'confirmed',
          appointmentId: appointment?._id ? String(appointment._id) : current.appointmentId,
          lastConfirmationError: null,
        },
      },
      { new: true }
    );

    return {
      payment: confirmedPayment,
      appointment,
      alreadyConfirmed: Boolean(confirmRes.alreadyConfirmed),
    };
  } catch (confirmErr) {
    const status = confirmErr.statusCode || 500;

    // 409 / 410 / 404 => slot cannot be confirmed (late payment after slot taken or time passed)
    if (status === 409 || status === 410 || status === 404) {
      const marked = await Payment.findByIdAndUpdate(
        current._id,
        {
          $set: {
            bookingStatus: 'refund_required',
            lastConfirmationError: confirmErr.message,
          },
        },
        { new: true }
      );

      const refunded = await initiateRefundForPayment(
        marked,
        confirmErr.message || 'Slot unavailable after payment capture'
      );

      return {
        payment: refunded,
        appointment: null,
      };
    }

    // Transient / Appointment Service unavailable => preserve captured payment & schedule recovery
    const failedBooking = await Payment.findByIdAndUpdate(
      current._id,
      {
        $set: {
          bookingStatus: 'confirmation_failed',
          lastConfirmationError: confirmErr.message || 'Appointment confirmation temporarily unavailable',
        },
        $inc: { confirmationAttempts: 1 },
      },
      { new: true }
    );

    return {
      payment: failedBooking,
      appointment: null,
    };
  }
}

/**
 * Marks a payment as failed without ever downgrading a captured/refunded payment.
 */
async function markPaymentFailed(paymentDoc, reason, rpPaymentId = null) {
  if (!paymentDoc || NON_DOWNGRADABLE_PAYMENT_STATUSES.has(paymentDoc.status)) {
    return paymentDoc;
  }

  const update = {
    status: 'failed',
    failureReason: reason || 'Payment failed',
  };
  if (rpPaymentId && !paymentDoc.razorpayPaymentId) {
    update.razorpayPaymentId = rpPaymentId;
  }

  return Payment.findOneAndUpdate(
    {
      _id: paymentDoc._id,
      status: { $nin: Array.from(NON_DOWNGRADABLE_PAYMENT_STATUSES) },
    },
    { $set: update },
    { new: true }
  );
}

/**
 * Verifies Razorpay Checkout response signature, fetches authoritative payment
 * from Razorpay, validates amount/currency/order/status, and finalizes booking.
 */
async function verifyAndFinalizePayment({
  razorpayOrderId,
  razorpayPaymentId,
  razorpaySignature,
  patientId,
}) {
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new AppError(
      'razorpay_order_id, razorpay_payment_id, and razorpay_signature are required.',
      400
    );
  }

  const payment = await Payment.findOne({ razorpayOrderId: String(razorpayOrderId) });
  if (!payment) {
    throw new AppError('Payment order record not found.', 404);
  }

  if (String(payment.patientId) !== String(patientId)) {
    throw new AppError('Forbidden: You are not authorized to verify this payment.', 403);
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    throw new AppError('Razorpay API credentials are not configured on the server.', 503);
  }

  // Always verify signature against stored backend razorpayOrderId
  const isSignatureValid = verifyPaymentSignature({
    orderId: payment.razorpayOrderId,
    paymentId: razorpayPaymentId,
    signature: razorpaySignature,
    secret: keySecret,
  });

  if (!isSignatureValid) {
    throw new AppError('Invalid Razorpay payment signature.', 400, 'INVALID_SIGNATURE');
  }

  // Fetch authoritative payment state from Razorpay
  const rpPayment = await razorpayService.fetchPayment(String(razorpayPaymentId));
  if (!rpPayment) {
    throw new AppError('Unable to retrieve payment details from Razorpay.', 502);
  }

  if (rpPayment.order_id !== payment.razorpayOrderId) {
    throw new AppError('Payment does not belong to the expected Razorpay order.', 400, 'ORDER_MISMATCH');
  }

  if (Number(rpPayment.amount) !== payment.amount) {
    throw new AppError('Payment amount does not match locked consultation fee.', 400, 'AMOUNT_MISMATCH');
  }

  if (rpPayment.currency !== payment.currency) {
    throw new AppError('Payment currency does not match expected currency.', 400, 'CURRENCY_MISMATCH');
  }

  if (rpPayment.status === 'authorized') {
    const updatedAuth = await Payment.findOneAndUpdate(
      {
        _id: payment._id,
        status: { $in: ['created', 'pending', 'authorized'] },
      },
      {
        $set: {
          status: 'authorized',
          razorpayPaymentId: rpPayment.id,
        },
      },
      { new: true }
    );

    return {
      httpStatus: 202,
      payment: sanitizePayment(updatedAuth || payment),
      appointment: null,
      message: 'Payment is authorized and awaiting capture confirmation.',
    };
  }

  if (rpPayment.status === 'captured') {
    const result = await finalizeCapturedPayment(payment, rpPayment);
    return {
      httpStatus: 200,
      payment: sanitizePayment(result.payment),
      appointment: result.appointment,
      alreadyConfirmed: result.alreadyConfirmed,
      message:
        result.payment.bookingStatus === 'confirmed'
          ? 'Payment verified and appointment confirmed.'
          : result.payment.bookingStatus === 'refund_required'
          ? 'Payment was captured, but the slot was no longer available. A full refund has been initiated.'
          : 'Payment captured. Appointment confirmation is being finalized.',
    };
  }

  // Failed or other non-captured status
  const failed = await markPaymentFailed(
    payment,
    rpPayment.error_description || rpPayment.error_reason || `Payment status: ${rpPayment.status}`,
    rpPayment.id
  );

  return {
    httpStatus: 402,
    payment: sanitizePayment(failed),
    appointment: null,
    message: failed?.failureReason || 'Payment was not captured.',
  };
}

/**
 * Processes a persisted WebhookEvent idempotently.
 */
async function processWebhookEvent(webhookEventDoc) {
  const payload = webhookEventDoc.payload || {};
  const eventType = webhookEventDoc.eventType;

  try {
    if (eventType === 'payment.authorized') {
      const rpPayment = payload.payload?.payment?.entity;
      if (rpPayment?.order_id) {
        await Payment.findOneAndUpdate(
          {
            razorpayOrderId: rpPayment.order_id,
            status: { $in: ['created', 'pending'] },
          },
          {
            $set: {
              status: 'authorized',
              razorpayPaymentId: rpPayment.id,
            },
          }
        );
      }
    } else if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const rpPayment = payload.payload?.payment?.entity;
      const rpOrder = payload.payload?.order?.entity;
      const orderId = rpPayment?.order_id || rpOrder?.id;

      if (orderId) {
        const payment = await Payment.findOne({ razorpayOrderId: orderId });
        if (payment) {
          const entity = rpPayment || {
            id: payment.razorpayPaymentId,
            order_id: orderId,
            amount: rpOrder?.amount_paid ?? rpOrder?.amount ?? payment.amount,
            currency: rpOrder?.currency ?? payment.currency,
            status: 'captured',
          };
          await finalizeCapturedPayment(payment, entity);
        }
      }
    } else if (eventType === 'payment.failed') {
      const rpPayment = payload.payload?.payment?.entity;
      if (rpPayment?.order_id) {
        const payment = await Payment.findOne({ razorpayOrderId: rpPayment.order_id });
        if (payment) {
          await markPaymentFailed(
            payment,
            rpPayment.error_description || rpPayment.error_reason || 'Payment failed',
            rpPayment.id
          );
        }
      }
    } else if (eventType === 'refund.processed' || eventType === 'refund.failed') {
      const rpRefund = payload.payload?.refund?.entity;
      if (rpRefund?.payment_id || rpRefund?.id) {
        const query = rpRefund.id
          ? { $or: [{ razorpayRefundId: rpRefund.id }, { razorpayPaymentId: rpRefund.payment_id }] }
          : { razorpayPaymentId: rpRefund.payment_id };
        const payment = await Payment.findOne(query);
        if (payment) {
          if (eventType === 'refund.processed') {
            const refundAmt = Number(rpRefund.amount || payment.refundAmount || payment.amount);
            const isFull = refundAmt >= (payment.capturedAmount || payment.amount);
            await Payment.findByIdAndUpdate(payment._id, {
              $set: {
                razorpayRefundId: rpRefund.id || payment.razorpayRefundId,
                refundAmount: refundAmt,
                refundStatus: 'processed',
                status: isFull ? 'refunded' : 'partially_refunded',
                settlementStatus: isFull ? 'not_applicable' : payment.settlementStatus,
                refundedAt: payment.refundedAt || new Date(),
              },
            });
          } else {
            await Payment.findByIdAndUpdate(payment._id, {
              $set: {
                razorpayRefundId: rpRefund.id || payment.razorpayRefundId,
                refundStatus: 'failed',
                status: 'captured',
              },
            });
          }
        }
      }
    }

    await WebhookEvent.findByIdAndUpdate(webhookEventDoc._id, {
      $set: {
        status: 'processed',
        processedAt: new Date(),
        lastError: null,
      },
      $inc: { attempts: 1 },
    });
  } catch (err) {
    await WebhookEvent.findByIdAndUpdate(webhookEventDoc._id, {
      $set: {
        status: 'failed',
        lastError: err.message,
      },
      $inc: { attempts: 1 },
    });
    throw err;
  }
}

module.exports = {
  sanitizePayment,
  createOrReuseOrder,
  verifyAndFinalizePayment,
  finalizeCapturedPayment,
  initiateRefundForPayment,
  markPaymentFailed,
  processWebhookEvent,
};
