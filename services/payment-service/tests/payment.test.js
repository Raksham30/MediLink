/**
 * Automated Test Suite for MediLink Payment Service (Razorpay Integration)
 *
 * All external Razorpay API calls and inter-service HTTP calls are mocked.
 * No real financial transactions are executed.
 */

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

process.env.NODE_ENV = 'test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_mock_key_id';
process.env.RAZORPAY_KEY_SECRET = 'mock_razorpay_key_secret_123456';
process.env.RAZORPAY_WEBHOOK_SECRET = 'mock_razorpay_webhook_secret_654321';

const app = require('../src/app');
const Payment = require('../src/models/Payment');
const WebhookEvent = require('../src/models/WebhookEvent');
const razorpayService = require('../src/services/razorpayService');
const appointmentClient = require('../src/services/appointmentClient');
const hospitalClient = require('../src/services/hospitalClient');
const { runRecoveryPass } = require('../src/services/recoveryService');

let server;
let baseUrl;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const createToken = (userId, role = 'patient') =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const TEST_PREFIX = 'paytest-' + Date.now();
const PATIENT_ALICE = `${TEST_PREFIX}-alice`;
const PATIENT_BOB = `${TEST_PREFIX}-bob`;
const ADMIN_USER = `${TEST_PREFIX}-admin`;
const HOSPITAL_ID = `${TEST_PREFIX}-hosp-1`;
const OTHER_HOSPITAL_ID = `${TEST_PREFIX}-hosp-other`;
const DOCTOR_ID = `${TEST_PREFIX}-doc-1`;

const aliceToken = createToken(PATIENT_ALICE, 'patient');
const bobToken = createToken(PATIENT_BOB, 'patient');
const adminToken = createToken(ADMIN_USER, 'admin');

function signCheckout(orderId, paymentId) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signWebhook(rawBodyString) {
  return crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBodyString)
    .digest('hex');
}

// Mutable mock state per test
let mockHolds = new Map();
let mockRpOrdersCreated = 0;
let mockRpPayments = new Map();
let mockConfirmOutcome = 'success';
let mockConfirmedAppointments = new Map();
let mockRefundCalls = 0;

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/payment-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }

  await Payment.syncIndexes();
  await WebhookEvent.syncIndexes();

  // Stub hospitalClient
  hospitalClient.validateDoctorAndHospital = async ({ hospitalId, doctorId }) => ({
    hospitalId,
    hospitalName: 'MediLink General Hospital',
    categoryName: 'Cardiology',
    doctorId,
    doctorName: 'Dr. John Smith',
    amount: 200,
    currency: 'INR',
    feeSource: 'hospital',
  });

  hospitalClient.getHospitalsByAdmin = async (adminId) => {
    if (adminId === ADMIN_USER) {
      return [{ _id: HOSPITAL_ID, name: 'MediLink General Hospital' }];
    }
    return [];
  };

  // Stub appointmentClient
  appointmentClient.getHold = async (holdId) => {
    const h = mockHolds.get(String(holdId));
    if (!h) {
      const err = new Error('Slot hold not found');
      err.statusCode = 404;
      throw err;
    }
    return h;
  };

  appointmentClient.confirmPayment = async ({ holdId, paymentId }) => {
    if (mockConfirmOutcome === 'unavailable') {
      const err = new Error('Appointment Service temporarily unavailable');
      err.statusCode = 503;
      throw err;
    }
    if (mockConfirmOutcome === 'conflict') {
      const err = new Error('Slot already booked by another patient');
      err.statusCode = 409;
      throw err;
    }

    if (mockConfirmedAppointments.has(paymentId)) {
      return {
        success: true,
        alreadyConfirmed: true,
        data: mockConfirmedAppointments.get(paymentId),
      };
    }

    const appt = {
      _id: 'appt_' + paymentId,
      holdId,
      paymentId,
      status: 'scheduled',
      paymentStatus: 'paid',
      date: new Date(Date.now() + 86400000).toISOString(),
    };
    mockConfirmedAppointments.set(paymentId, appt);
    return {
      success: true,
      alreadyConfirmed: false,
      data: appt,
    };
  };

  // Stub razorpayService
  razorpayService.createOrder = async ({ amount, currency, receipt }) => {
    mockRpOrdersCreated += 1;
    return {
      id: `order_mock_${mockRpOrdersCreated}_${Date.now()}`,
      amount,
      currency,
      receipt,
      status: 'created',
    };
  };

  razorpayService.fetchPayment = async (paymentId) => {
    return mockRpPayments.get(paymentId) || null;
  };

  razorpayService.refundPayment = async (paymentId, { amount }) => {
    mockRefundCalls += 1;
    return {
      id: `rfnd_mock_${mockRefundCalls}_${Date.now()}`,
      payment_id: paymentId,
      amount,
      status: 'processed',
    };
  };

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

beforeEach(() => {
  mockConfirmOutcome = 'success';
  mockRefundCalls = 0;
});

after(async () => {
  try {
    await Payment.deleteMany({
      patientId: { $in: [PATIENT_ALICE, PATIENT_BOB] },
    });
    await WebhookEvent.deleteMany({
      eventId: { $regex: `^${TEST_PREFIX}` },
    });
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Payment Service (Razorpay Integration)', () => {
  const makeHold = (id, overrides = {}) => {
    const hold = {
      _id: id,
      patientId: PATIENT_ALICE,
      patientName: 'Alice Patient',
      hospitalId: HOSPITAL_ID,
      categoryId: 'Cardiology',
      doctorId: DOCTOR_ID,
      date: new Date(Date.now() + 86400000).toISOString(),
      expiresAt: new Date(Date.now() + 600000).toISOString(),
      status: 'held',
      amount: 200,
      currency: 'INR',
      feeSource: 'hospital',
      ...overrides,
    };
    mockHolds.set(id, hold);
    return hold;
  };

  test('1. ₹2 creates a Razorpay order for 200 paise & ignores frontend amount manipulation', async () => {
    const holdId = `${TEST_PREFIX}-hold-1`;
    makeHold(holdId, { amount: 200 });

    const res = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        holdId,
        amount: 0, // Attempted frontend manipulation must have zero effect
        patientId: PATIENT_BOB,
      }),
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.amount, 200);
    assert.equal(data.currency, 'INR');
    assert.equal(data.razorpayKeyId, 'rzp_test_mock_key_id');
    assert.ok(data.razorpayOrderId.startsWith('order_mock_'));
  });

  test('2. Unauthorized, expired, free (0 paise), and another patient holds are rejected', async () => {
    const holdId = `${TEST_PREFIX}-hold-auth`;
    makeHold(holdId);

    // Unauthenticated
    const unauth = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ holdId }),
    });
    assert.equal(unauth.status, 401);

    // Another patient's hold
    const wrongUser = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({ holdId }),
    });
    assert.equal(wrongUser.status, 403);

    // Expired hold
    const expiredHoldId = `${TEST_PREFIX}-hold-exp`;
    makeHold(expiredHoldId, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    const expiredRes = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId: expiredHoldId }),
    });
    assert.equal(expiredRes.status, 410);

    // Free consultation (0 paise) does not require Razorpay order
    const freeHoldId = `${TEST_PREFIX}-hold-free`;
    makeHold(freeHoldId, { amount: 0 });
    const freeRes = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId: freeHoldId }),
    });
    const freeData = await freeRes.json();
    assert.equal(freeRes.status, 400);
    assert.equal(freeData.code, 'FREE_CONSULTATION');
  });

  test('3. Concurrent order requests for same hold do not create conflicting active orders', async () => {
    const holdId = `${TEST_PREFIX}-hold-concurrent`;
    makeHold(holdId, { amount: 200 });
    const beforeCount = mockRpOrdersCreated;

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/payments/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({ holdId }),
      }),
      fetch(`${baseUrl}/api/payments/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({ holdId }),
      }),
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const d1 = await r1.json();
    const d2 = await r2.json();
    assert.equal(d1.razorpayOrderId, d2.razorpayOrderId);
    assert.equal(mockRpOrdersCreated - beforeCount, 1, 'Only 1 Razorpay order should be created');
  });

  test('4. Verification: rejects invalid signature, amount mismatch, currency mismatch, and uncaptured authorized payments', async () => {
    const holdId = `${TEST_PREFIX}-hold-verify-checks`;
    makeHold(holdId, { amount: 200 });

    const orderRes = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId }),
    });
    const { razorpayOrderId } = await orderRes.json();

    // Invalid signature
    const badSig = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: 'pay_bad_sig',
        razorpay_signature: '0'.repeat(64),
      }),
    });
    assert.equal(badSig.status, 400);

    // Amount mismatch
    mockRpPayments.set('pay_wrong_amt', {
      id: 'pay_wrong_amt',
      order_id: razorpayOrderId,
      amount: 100,
      currency: 'INR',
      status: 'captured',
    });
    const badAmt = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: 'pay_wrong_amt',
        razorpay_signature: signCheckout(razorpayOrderId, 'pay_wrong_amt'),
      }),
    });
    assert.equal(badAmt.status, 400);

    // Currency mismatch
    mockRpPayments.set('pay_wrong_cur', {
      id: 'pay_wrong_cur',
      order_id: razorpayOrderId,
      amount: 200,
      currency: 'USD',
      status: 'captured',
    });
    const badCur = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: 'pay_wrong_cur',
        razorpay_signature: signCheckout(razorpayOrderId, 'pay_wrong_cur'),
      }),
    });
    assert.equal(badCur.status, 400);

    // Authorized (uncaptured) payment must NOT confirm appointment
    mockRpPayments.set('pay_auth_only', {
      id: 'pay_auth_only',
      order_id: razorpayOrderId,
      amount: 200,
      currency: 'INR',
      status: 'authorized',
    });
    const authOnlyRes = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: 'pay_auth_only',
        razorpay_signature: signCheckout(razorpayOrderId, 'pay_auth_only'),
      }),
    });
    const authOnlyData = await authOnlyRes.json();
    assert.equal(authOnlyRes.status, 202);
    assert.equal(authOnlyData.data.payment.status, 'authorized');
    assert.equal(authOnlyData.data.payment.bookingStatus, 'pending');
    assert.equal(authOnlyData.data.appointment, null);
  });

  test('5. Successful captured payment confirms exactly one appointment & duplicate verify is idempotent', async () => {
    const holdId = `${TEST_PREFIX}-hold-success`;
    makeHold(holdId, { amount: 200 });

    const orderRes = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId }),
    });
    const { razorpayOrderId, paymentId } = await orderRes.json();

    const rpPayId = `pay_captured_${Date.now()}`;
    mockRpPayments.set(rpPayId, {
      id: rpPayId,
      order_id: razorpayOrderId,
      amount: 200,
      currency: 'INR',
      status: 'captured',
    });
    const sig = signCheckout(razorpayOrderId, rpPayId);

    const v1 = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: rpPayId,
        razorpay_signature: sig,
      }),
    });
    const d1 = await v1.json();
    assert.equal(v1.status, 200);
    assert.equal(d1.data.payment.status, 'captured');
    assert.equal(d1.data.payment.bookingStatus, 'confirmed');
    assert.ok(d1.data.appointment._id);

    // Duplicate verification is idempotent
    const v2 = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: rpPayId,
        razorpay_signature: sig,
      }),
    });
    const d2 = await v2.json();
    assert.equal(v2.status, 200);
    assert.equal(d2.data.alreadyConfirmed, true);
    assert.equal(d2.data.payment.paymentId, paymentId);
  });

  test('6. Webhooks: invalid signature rejected, valid payment.captured confirms appointment, duplicate webhook is idempotent', async () => {
    const holdId = `${TEST_PREFIX}-hold-webhook`;
    makeHold(holdId, { amount: 200 });

    const orderRes = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId }),
    });
    const { razorpayOrderId } = await orderRes.json();

    const rpPayId = `pay_wh_${Date.now()}`;
    const eventId = `${TEST_PREFIX}-evt-captured`;
    const bodyStr = JSON.stringify({
      entity: 'event',
      event: 'payment.captured',
      created_at: Math.floor(Date.now() / 1000),
      payload: {
        payment: {
          entity: {
            id: rpPayId,
            order_id: razorpayOrderId,
            amount: 200,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });

    // Bad webhook signature
    const badWh = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': 'f'.repeat(64),
        'x-razorpay-event-id': eventId,
      },
      body: bodyStr,
    });
    assert.equal(badWh.status, 401);

    // Valid webhook
    const whSig = signWebhook(bodyStr);
    const wh1 = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': whSig,
        'x-razorpay-event-id': eventId,
      },
      body: bodyStr,
    });
    assert.equal(wh1.status, 200);

    const updated = await Payment.findOne({ razorpayOrderId });
    assert.equal(updated.status, 'captured');
    assert.equal(updated.bookingStatus, 'confirmed');

    // Duplicate webhook
    const wh2 = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': whSig,
        'x-razorpay-event-id': eventId,
      },
      body: bodyStr,
    });
    const wh2Data = await wh2.json();
    assert.equal(wh2.status, 200);
    assert.equal(wh2Data.duplicate, true);
  });

  test('7. Failed payment does not confirm appointment; late payment on taken slot initiates idempotent refund', async () => {
    // Part A: Failed payment
    const failHoldId = `${TEST_PREFIX}-hold-fail`;
    makeHold(failHoldId, { amount: 200 });
    const failOrder = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId: failHoldId }),
    }).then((r) => r.json());

    const failBody = JSON.stringify({
      entity: 'event',
      event: 'payment.failed',
      created_at: Math.floor(Date.now() / 1000),
      payload: {
        payment: {
          entity: {
            id: `pay_fail_${Date.now()}`,
            order_id: failOrder.razorpayOrderId,
            amount: 200,
            currency: 'INR',
            status: 'failed',
            error_description: 'Insufficient funds',
          },
        },
      },
    });
    const failWh = await fetch(`${baseUrl}/api/payments/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': signWebhook(failBody),
        'x-razorpay-event-id': `${TEST_PREFIX}-evt-fail`,
      },
      body: failBody,
    });
    assert.equal(failWh.status, 200);
    const failedDoc = await Payment.findById(failOrder.paymentId);
    assert.equal(failedDoc.status, 'failed');
    assert.equal(failedDoc.bookingStatus, 'pending');
    assert.equal(failedDoc.appointmentId, null);

    // Part B: Late payment on taken slot -> captured payment preserved + idempotent refund
    const lateHoldId = `${TEST_PREFIX}-hold-late-conflict`;
    makeHold(lateHoldId, { amount: 200 });
    const lateOrder = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId: lateHoldId }),
    }).then((r) => r.json());

    mockConfirmOutcome = 'conflict';
    const rpLateId = `pay_late_${Date.now()}`;
    mockRpPayments.set(rpLateId, {
      id: rpLateId,
      order_id: lateOrder.razorpayOrderId,
      amount: 200,
      currency: 'INR',
      status: 'captured',
    });

    const lateVerify = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: lateOrder.razorpayOrderId,
        razorpay_payment_id: rpLateId,
        razorpay_signature: signCheckout(lateOrder.razorpayOrderId, rpLateId),
      }),
    });
    const lateData = await lateVerify.json();
    assert.equal(lateVerify.status, 200);
    assert.equal(lateData.data.payment.bookingStatus, 'refund_required');
    assert.equal(lateData.data.payment.status, 'refunded');
    assert.equal(lateData.data.payment.refundStatus, 'processed');
    assert.equal(mockRefundCalls, 1);

    // Calling refund again must NOT issue a second refund
    const retryRefund = await fetch(
      `${baseUrl}/api/payments/admin/${lateOrder.paymentId}/refund`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ reason: 'Duplicate refund check' }),
      }
    );
    assert.equal(retryRefund.status, 400);
    assert.equal(mockRefundCalls, 1);
  });

  test('8. Appointment Service outage preserves captured payment & recovery pass confirms booking later', async () => {
    const holdId = `${TEST_PREFIX}-hold-outage`;
    makeHold(holdId, { amount: 200 });

    const order = await fetch(`${baseUrl}/api/payments/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ holdId }),
    }).then((r) => r.json());

    mockConfirmOutcome = 'unavailable';
    const rpOutageId = `pay_outage_${Date.now()}`;
    mockRpPayments.set(rpOutageId, {
      id: rpOutageId,
      order_id: order.razorpayOrderId,
      amount: 200,
      currency: 'INR',
      status: 'captured',
    });

    const vRes = await fetch(`${baseUrl}/api/payments/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        razorpay_order_id: order.razorpayOrderId,
        razorpay_payment_id: rpOutageId,
        razorpay_signature: signCheckout(order.razorpayOrderId, rpOutageId),
      }),
    });
    const vData = await vRes.json();
    assert.equal(vRes.status, 200);
    assert.equal(vData.data.payment.status, 'captured', 'Captured payment must NOT be marked failed');
    assert.equal(vData.data.payment.bookingStatus, 'confirmation_failed');

    // Appointment Service recovers -> recovery pass confirms the appointment
    mockConfirmOutcome = 'success';
    const recovery = await runRecoveryPass();
    assert.ok(recovery.confirmationsRetried >= 1);

    const recovered = await Payment.findById(order.paymentId);
    assert.equal(recovered.status, 'captured');
    assert.equal(recovered.bookingStatus, 'confirmed');
    assert.ok(recovered.appointmentId);
  });

  test('9. History & Admin Transactions: strict scoping and role authorization', async () => {
    // Patient Alice sees only her own history
    const aliceHist = await fetch(`${baseUrl}/api/payments/history`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    }).then((r) => r.json());
    assert.equal(aliceHist.success, true);
    assert.ok(aliceHist.data.length > 0);
    assert.ok(aliceHist.data.every((p) => p.patientId === PATIENT_ALICE));

    // Patient Bob sees 0 of Alice's transactions
    const bobHist = await fetch(`${baseUrl}/api/payments/history`, {
      headers: { Authorization: `Bearer ${bobToken}` },
    }).then((r) => r.json());
    assert.equal(bobHist.data.length, 0);

    // Patient cannot access admin transactions
    const patientAdminReq = await fetch(`${baseUrl}/api/payments/admin/transactions`, {
      headers: { Authorization: `Bearer ${aliceToken}` },
    });
    assert.equal(patientAdminReq.status, 403);

    // Admin sees transactions for owned hospital
    const adminTx = await fetch(`${baseUrl}/api/payments/admin/transactions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    }).then((r) => r.json());
    assert.equal(adminTx.success, true);
    assert.ok(adminTx.summary.totalCapturedAmount >= 200);

    // Admin cannot query a hospital they do not own
    const forbiddenHosp = await fetch(
      `${baseUrl}/api/payments/admin/transactions?hospitalId=${OTHER_HOSPITAL_ID}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(forbiddenHosp.status, 403);
  });
});
