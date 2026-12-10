const WebhookEvent = require('../models/WebhookEvent');
const paymentService = require('../services/paymentService');
const { verifyWebhookSignature } = require('../utils/signatureVerification');

/**
 * Extracts a deterministic event ID from Razorpay headers or payload
 * so duplicate webhook deliveries are cleanly deduplicated.
 */
function resolveEventId(req, payload) {
  const headerEventId = req.headers['x-razorpay-event-id'];
  if (headerEventId && String(headerEventId).trim()) {
    return String(headerEventId).trim();
  }

  const eventType = payload.event || 'unknown';
  const entityId =
    payload.payload?.payment?.entity?.id ||
    payload.payload?.refund?.entity?.id ||
    payload.payload?.order?.entity?.id ||
    'none';
  const createdAt = payload.created_at || '0';

  return `${eventType}:${entityId}:${createdAt}`;
}

/**
 * POST /api/payments/webhook
 * Public endpoint authenticated strictly via X-Razorpay-Signature on the raw body.
 */
const handleRazorpayWebhook = async (req, res, next) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) {
      return res.status(503).json({
        success: false,
        code: 'WEBHOOK_SECRET_NOT_CONFIGURED',
        message: 'Razorpay webhook secret is not configured.',
      });
    }

    const signature = req.headers['x-razorpay-signature'];
    const rawBody = req.body;

    if (!rawBody || !Buffer.isBuffer(rawBody)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_RAW_BODY',
        message: 'Raw webhook request body is required for signature verification.',
      });
    }

    const isValid = verifyWebhookSignature({
      rawBody,
      signature,
      secret: webhookSecret,
    });

    if (!isValid) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_WEBHOOK_SIGNATURE',
        message: 'Invalid Razorpay webhook signature.',
      });
    }

    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return res.status(400).json({
        success: false,
        code: 'INVALID_JSON',
        message: 'Malformed JSON webhook payload.',
      });
    }

    const eventId = resolveEventId(req, payload);
    const eventType = String(payload.event || 'unknown');
    const rpPayment = payload.payload?.payment?.entity;
    const rpOrder = payload.payload?.order?.entity;
    const rpRefund = payload.payload?.refund?.entity;

    // Persist verified webhook event in MongoDB BEFORE acknowledging
    let webhookEventDoc;
    try {
      webhookEventDoc = await WebhookEvent.create({
        eventId,
        eventType,
        razorpayOrderId: rpPayment?.order_id || rpOrder?.id || null,
        razorpayPaymentId: rpPayment?.id || rpRefund?.payment_id || null,
        razorpayRefundId: rpRefund?.id || null,
        payload,
        status: 'received',
      });
    } catch (insertErr) {
      if (insertErr.code === 11000) {
        // Duplicate webhook event already received
        const existing = await WebhookEvent.findOne({ eventId });
        if (existing && existing.status === 'processed') {
          return res.status(200).json({
            success: true,
            duplicate: true,
            eventId,
            message: 'Webhook event already processed.',
          });
        }
        webhookEventDoc = existing;
      } else {
        throw insertErr;
      }
    }

    if (webhookEventDoc) {
      try {
        await paymentService.processWebhookEvent(webhookEventDoc);
      } catch (procErr) {
        // Event is safely persisted in MongoDB with status 'failed' for recovery worker retry;
        // Acknowledge receipt with 200 if persisted so Razorpay doesn't retry indefinitely
        // unless transient DB failure occurred before persistence.
        console.error(`[Webhook] Error processing persisted event ${eventId}:`, procErr.message);
      }
    }

    return res.status(200).json({
      success: true,
      eventId,
      eventType,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  handleRazorpayWebhook,
};
