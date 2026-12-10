const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

const app = require('../src/app');
const Payment = require('../src/models/Payment');
const paymentService = require('../src/services/paymentService');

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

describe('Payment Service — Internal Cancellation Refund', () => {
  let server;
  let baseUrl;

  const origFindOne = Payment.findOne;
  const origInitiateRefund = paymentService.initiateRefundForPayment;

  before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    Payment.findOne = origFindOne;
    paymentService.initiateRefundForPayment = origInitiateRefund;
  });

  it('rejects missing or invalid x-internal-secret', async () => {
    const res1 = await fetch(`${baseUrl}/internal/payments/refund-by-appointment`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointmentId: 'appt-1' }),
    });
    assert.equal(res1.status, 401);

    const res2 = await fetch(`${baseUrl}/internal/payments/refund-by-appointment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': 'wrong-secret',
      },
      body: JSON.stringify({ appointmentId: 'appt-1' }),
    });
    assert.equal(res2.status, 403);
  });

  it('triggers refund idempotently when a captured payment exists for the appointment', async () => {
    const paymentId = new mongoose.Types.ObjectId();
    Payment.findOne = () => ({
      sort: async () => ({
        _id: paymentId,
        appointmentId: 'appt-paid-1',
        status: 'captured',
        amount: 200,
      }),
    });

    let calledWith = null;
    paymentService.initiateRefundForPayment = async (id, reason) => {
      calledWith = { id: String(id), reason };
      return {
        _id: paymentId,
        appointmentId: 'appt-paid-1',
        status: 'refunded',
        refundStatus: 'processed',
        refundAmount: 200,
        amount: 200,
      };
    };

    const res = await fetch(`${baseUrl}/internal/payments/refund-by-appointment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({ appointmentId: 'appt-paid-1', reason: 'Patient cancelled' }),
    });

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.refunded, true);
    assert.equal(body.data.status, 'refunded');
    assert.equal(calledWith.id, String(paymentId));
  });
});
