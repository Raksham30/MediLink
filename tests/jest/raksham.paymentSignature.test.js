const crypto = require('crypto');
const {
  verifyPaymentSignature,
  verifyWebhookSignature,
} = require('../../services/payment-service/src/utils/signatureVerification');
const {
    finalizeCapturedPayment
} = require('../../services/payment-service/src/services/paymentService');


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
  test('5. finalizeCapturedPayment rejects mismatched payment amount', async () => {
    const paymentDoc = {
        amount: 50000,
        currency: 'INR'
    };

    const rpPaymentEntity = {
        id: 'pay_test_001',
        amount: 40000,
        currency: 'INR',
        status: 'captured'
    };

    await expect(
        finalizeCapturedPayment(paymentDoc, rpPaymentEntity)
    ).rejects.toThrow('Captured amount mismatch against locked fee.');
});
});
