const Payment = require('../models/Payment');
const WebhookEvent = require('../models/WebhookEvent');
const paymentService = require('./paymentService');

/**
 * Minimal persistent recovery mechanism for:
 * 1. Captured payments where Appointment Service was temporarily unavailable (`bookingStatus: 'confirmation_failed'`).
 * 2. Captured payments needing refunds whose refund wasn't processed yet (`bookingStatus: 'refund_required'`, `refundStatus: 'none' | 'failed'`).
 * 3. Persisted WebhookEvents that failed or remained in `'received'` state.
 */
async function runRecoveryPass() {
  const summary = {
    confirmationsRetried: 0,
    refundsRetried: 0,
    webhooksRetried: 0,
  };

  // 1. Retry captured payments whose booking confirmation previously failed transiently
  const pendingConfirmations = await Payment.find({
    status: 'captured',
    bookingStatus: 'confirmation_failed',
    confirmationAttempts: { $lt: 20 },
  })
    .sort({ updatedAt: 1 })
    .limit(10);

  for (const payment of pendingConfirmations) {
    try {
      await paymentService.finalizeCapturedPayment(payment, {
        id: payment.razorpayPaymentId,
        amount: payment.capturedAmount || payment.amount,
        currency: payment.currency,
      });
      summary.confirmationsRetried += 1;
    } catch (err) {
      console.error(`[Recovery] Confirmation retry failed for ${payment._id}:`, err.message);
    }
  }

  // 2. Retry pending/failed refunds for unconfirmable captured payments
  const pendingRefunds = await Payment.find({
    status: 'captured',
    bookingStatus: 'refund_required',
    refundStatus: { $in: ['none', 'failed'] },
  })
    .sort({ updatedAt: 1 })
    .limit(10);

  for (const payment of pendingRefunds) {
    try {
      await paymentService.initiateRefundForPayment(
        payment,
        payment.refundReason || 'Slot unavailable after payment capture'
      );
      summary.refundsRetried += 1;
    } catch (err) {
      console.error(`[Recovery] Refund retry failed for ${payment._id}:`, err.message);
    }
  }

  // 3. Retry incomplete webhook events older than 10 seconds
  const tenSecondsAgo = new Date(Date.now() - 10000);
  const incompleteWebhooks = await WebhookEvent.find({
    status: { $in: ['received', 'failed'] },
    attempts: { $lt: 10 },
    createdAt: { $lt: tenSecondsAgo },
  })
    .sort({ createdAt: 1 })
    .limit(10);

  for (const evt of incompleteWebhooks) {
    try {
      await paymentService.processWebhookEvent(evt);
      summary.webhooksRetried += 1;
    } catch (err) {
      console.error(`[Recovery] Webhook retry failed for ${evt.eventId}:`, err.message);
    }
  }

  return summary;
}

module.exports = {
  runRecoveryPass,
};
