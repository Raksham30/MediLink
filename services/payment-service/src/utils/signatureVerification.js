const crypto = require('crypto');


const HEX_64_REGEX = /^[0-9a-f]{64}$/i;

/**
 * Performs constant-time comparison of two SHA-256 hex digest strings.
 */
function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!HEX_64_REGEX.test(a) || !HEX_64_REGEX.test(b)) return false;

  const bufA = Buffer.from(a.toLowerCase(), 'hex');
  const bufB = Buffer.from(b.toLowerCase(), 'hex');

  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Razorpay Checkout payment signature:
 * expected = HMAC_SHA256(key_secret, `${orderId}|${paymentId}`)
 */
function verifyPaymentSignature({ orderId, paymentId, signature, secret }) {
  if (!orderId || !paymentId || !signature || !secret) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', String(secret))
    .update(`${String(orderId)}|${String(paymentId)}`)
    .digest('hex');

  return timingSafeHexEqual(expectedSignature, String(signature).trim());
}

/**
 * Verifies Razorpay Webhook signature against the raw request body Buffer/string:
 * expected = HMAC_SHA256(webhook_secret, rawBody)
 */
function verifyWebhookSignature({ rawBody, signature, secret }) {
  if (!rawBody || !signature || !secret) {
    return false;
  }

  const bodyInput = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expectedSignature = crypto
    .createHmac('sha256', String(secret))
    .update(bodyInput)
    .digest('hex');

  return timingSafeHexEqual(expectedSignature, String(signature).trim());
}

module.exports = {
  timingSafeHexEqual,
  verifyPaymentSignature,
  verifyWebhookSignature,
};
