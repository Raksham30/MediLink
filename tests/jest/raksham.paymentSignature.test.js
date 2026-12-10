const crypto = require('crypto');
const {
  timingSafeHexEqual,
  verifyPaymentSignature,
  verifyWebhookSignature,
} = require('../../services/payment-service/src/utils/signatureVerification');

describe('Raksham Sharma (24109985871) - Razorpay Signature & Webhook Verification', () => {
  const keySecret = 'rzp_test_secret_12345';
  const webhookSecret = 'whsec_test_secret_67890';

  test('1. verifyPaymentSignature returns true for valid HMAC-SHA256 orderId|paymentId signature', () => {
    const orderId = 'order_test_001';
    const paymentId = 'pay_test_001';
    const signature = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

    expect(
      verifyPaymentSignature({ orderId, paymentId, signature, secret: keySecret })
    ).toBe(true);
  });

  test('2. verifyPaymentSignature returns false when paymentId or signature is tampered', () => {
    const orderId = 'order_test_001';
    const signature = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|pay_test_001`)
      .digest('hex');

    expect(
      verifyPaymentSignature({
        orderId,
        paymentId: 'pay_tampered_999',
        signature,
        secret: keySecret,
      })
    ).toBe(false);
  });

  test('3. verifyPaymentSignature returns false when required parameters are missing', () => {
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: '', signature: 'abc', secret: keySecret })).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'abc', secret: '' })).toBe(false);
  });

  test('4. verifyWebhookSignature validates rawBuffer payload with webhook secret', () => {
    const rawBody = Buffer.from(JSON.stringify({ event: 'payment.captured', payload: { id: 'pay_1' } }));
    const signature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    expect(verifyWebhookSignature({ rawBody, signature, secret: webhookSecret })).toBe(true);
    expect(verifyWebhookSignature({ rawBody: Buffer.from('{"event":"tampered"}'), signature, secret: webhookSecret })).toBe(false);
  });

  test('5. timingSafeHexEqual rejects malformed or non-64-char hex digests safely', () => {
    const validHex = 'a'.repeat(64);
    expect(timingSafeHexEqual(validHex, validHex)).toBe(true);
    expect(timingSafeHexEqual('not-hex', validHex)).toBe(false);
    expect(timingSafeHexEqual('a'.repeat(32), validHex)).toBe(false);
  });
});
