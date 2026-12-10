/**
 * Automated Test Suite for MediLink Patient Appointment Booking & Price-Locking Module
 *
 * Tests:
 * 1. Slot Discovery & Statuses
 * 2. 10-Minute Temporary Slot Hold with Backend Price Snapshot
 * 3. Admin price change does NOT alter active hold's locked price snapshot
 * 4. Preventing Conflicting Holds by Other Patients
 * 5. Slot Hold Release & Immediate Re-availability
 * 6. Free Consultation (0 paise) Confirmation via Valid Hold
 * 7. Payment Bypass Prevention (direct booking rejected with 402 for paid slots)
 * 8. Internal Payment Confirmation (/internal/appointments/confirm-payment) + Idempotency
 * 9. Occupied Slot Protection & Late Payment Double-Book Prevention
 * 10. Hold Expiry Enforcement
 * 11. Concurrent Slot Hold Safety
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');
const hospitalClient = require('../src/services/hospitalClient');

let server;
let baseUrl;
let currentMockFee = 0;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const createToken = (userId, role = 'patient') =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const TEST_DOCTOR_ID = 'test-doc-booking-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
const TEST_HOSPITAL_ID = 'test-hosp-booking-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
const PATIENT_ALICE = 'test-patient-booking-alice-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
const PATIENT_BOB = 'test-patient-booking-bob-' + Date.now() + '-' + Math.floor(Math.random() * 10000);

const aliceToken = createToken(PATIENT_ALICE, 'patient');
const bobToken = createToken(PATIENT_BOB, 'patient');

const futureDateObj = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const TEST_DATE_STR = futureDateObj.toISOString().split('T')[0];
const TEST_SLOT_DATETIME = `${TEST_DATE_STR}T10:00:00.000Z`;
const TEST_SLOT_DATETIME_2 = `${TEST_DATE_STR}T11:00:00.000Z`;

const originalResolvePricing = hospitalClient.resolveDoctorPricing;

before(async () => {
  hospitalClient.resolveDoctorPricing = async ({ hospitalId, categoryId, doctorId }) => ({
    hospitalId,
    hospitalName: 'Test Hospital',
    categoryName: categoryId || 'Cardiology',
    doctorId,
    doctorName: 'Dr. Test',
    specialization: categoryId || 'Cardiology',
    amount: currentMockFee,
    currency: 'INR',
    feeSource: currentMockFee === 0 ? 'doctor' : 'hospital',
  });

  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }

  await Appointment.syncIndexes();
  await SlotHold.syncIndexes();

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

after(async () => {
  hospitalClient.resolveDoctorPricing = originalResolvePricing;

  try {
    await Appointment.deleteMany({
      $or: [{ doctorId: TEST_DOCTOR_ID }, { patientId: { $in: [PATIENT_ALICE, PATIENT_BOB] } }],
    });
    await SlotHold.deleteMany({
      $or: [{ doctorId: TEST_DOCTOR_ID }, { patientId: { $in: [PATIENT_ALICE, PATIENT_BOB] } }],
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

describe('Patient Appointment Booking & Price Lock Module', () => {
  test('1. Slot Discovery: returns available slots for a doctor on a given date', async () => {
    const res = await fetch(
      `${baseUrl}/api/appointments/slots?doctorId=${TEST_DOCTOR_ID}&date=${TEST_DATE_STR}`
    );
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.data.doctorId, TEST_DOCTOR_ID);
    assert.equal(data.data.date, TEST_DATE_STR);
    assert.ok(Array.isArray(data.data.slots));
    assert.ok(data.data.slots.length >= 10);

    const targetSlot = data.data.slots.find((s) => s.datetime === TEST_SLOT_DATETIME);
    assert.ok(targetSlot, 'Test slot 10:00 AM should exist in schedule');
    assert.equal(targetSlot.status, 'available');
  });

  test('2. 10-Minute Temporary Hold & Price Lock: locks ₹2 (200 paise) and ignores mid-hold fee changes', async () => {
    currentMockFee = 200;
    const res = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        categoryId: 'Cardiology',
        date: TEST_SLOT_DATETIME,
      }),
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.ok(data.data.holdId);
    assert.equal(data.data.patientId, PATIENT_ALICE);
    assert.equal(data.data.amount, 200);
    assert.equal(data.data.currency, 'INR');
    assert.equal(data.data.feeSource, 'hospital');
    assert.equal(data.data.expiresInSeconds, 600);

    // Admin changes hospital price to ₹50 (5000 paise) mid-checkout
    currentMockFee = 5000;

    // Re-acquiring / checking out Alice's active hold retains the original 200 paise price snapshot
    const checkoutRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${data.data.holdId}/checkout`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({
          patientName: 'Alice Locked Price',
        }),
      }
    );
    const checkoutData = await checkoutRes.json();
    assert.equal(checkoutRes.status, 200);
    assert.equal(checkoutData.data.amount, 200, 'Active hold must retain locked 200 paise fee');
  });

  test('3. Conflict Prevention: Patient Bob is prevented from holding or booking Alice held slot', async () => {
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const holdData = await holdRes.json();

    assert.equal(holdRes.status, 409);
    assert.equal(holdData.success, false);
    assert.match(holdData.message, /temporarily on hold by another patient/i);
    assert.ok(holdData.secondsRemaining > 0);

    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const bookData = await bookRes.json();
    assert.equal(bookRes.status, 409);
    assert.match(bookData.message, /currently held by another patient/i);
  });

  test('4. Payment Bypass Prevention: paid hold cannot be confirmed via POST /api/appointments', async () => {
    const hold = await SlotHold.findOne({
      doctorId: TEST_DOCTOR_ID,
      patientId: PATIENT_ALICE,
      date: new Date(TEST_SLOT_DATETIME),
      status: 'held',
    });
    assert.ok(hold);

    const bypassRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
        holdId: hold._id.toString(),
        patientName: 'Alice Bypass Attempt',
        amount: 0, // Frontend manipulation attempt must be ignored
        paymentStatus: 'paid',
      }),
    });
    const bypassData = await bypassRes.json();
    assert.equal(bypassRes.status, 402, 'Direct booking of paid hold must be rejected with 402');
    assert.equal(bypassData.code, 'PAYMENT_REQUIRED');
  });

  test('5. Slot Hold Release & Free Consultation (0 paise): Alice releases, Bob holds free slot and confirms', async () => {
    const hold = await SlotHold.findOne({
      doctorId: TEST_DOCTOR_ID,
      patientId: PATIENT_ALICE,
      date: new Date(TEST_SLOT_DATETIME),
    });
    assert.ok(hold);

    const releaseRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${hold._id}/release`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({}),
      }
    );
    assert.equal(releaseRes.status, 200);

    // Set consultation fee to 0 paise (free consultation)
    currentMockFee = 0;

    const bobHoldRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const bobHoldData = await bobHoldRes.json();
    assert.equal(bobHoldRes.status, 200);
    assert.equal(bobHoldData.data.amount, 0);

    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        patientName: 'Grandma Smith',
        issueDescription: 'Mild hypertension checkup',
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
        holdId: bobHoldData.data.holdId,
      }),
    });
    const bookData = await bookRes.json();

    assert.equal(bookRes.status, 201);
    assert.equal(bookData.success, true);
    assert.equal(bookData.data.patientId, PATIENT_BOB);
    assert.equal(bookData.data.patientName, 'Grandma Smith');
    assert.equal(bookData.data.amount, 0);
    assert.equal(bookData.data.paymentStatus, 'paid');

    const updatedHold = await SlotHold.findById(bobHoldData.data.holdId);
    assert.equal(updatedHold.status, 'confirmed');
  });

  test('6. Internal Payment Confirmation: requires internal secret & confirms paid appointment idempotently', async () => {
    const PAID_SLOT = `${TEST_DATE_STR}T15:00:00.000Z`;
    currentMockFee = 200;

    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: PAID_SLOT,
        patientName: 'Alice Paid',
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 200);
    const holdId = holdData.data.holdId;

    // Unauthenticated call to internal endpoint must fail
    const unauthInternal = await fetch(`${baseUrl}/internal/appointments/confirm-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': PATIENT_ALICE,
      },
      body: JSON.stringify({
        holdId,
        paymentId: 'pay_internal_test_1',
        razorpayPaymentId: 'pay_rzp_1',
        amount: 200,
        currency: 'INR',
      }),
    });
    assert.equal(unauthInternal.status, 401);

    // Authenticated internal call confirms exactly once
    const confirm1 = await fetch(`${baseUrl}/internal/appointments/confirm-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        holdId,
        paymentId: 'pay_internal_test_1',
        razorpayOrderId: 'order_rzp_1',
        razorpayPaymentId: 'pay_rzp_1',
        amount: 200,
        currency: 'INR',
      }),
    });
    const confirm1Data = await confirm1.json();
    assert.equal(confirm1.status, 201);
    assert.equal(confirm1Data.data.paymentStatus, 'paid');
    assert.equal(confirm1Data.data.amount, 200);

    // Duplicate concurrent/retry call returns same appointment idempotently
    const confirm2 = await fetch(`${baseUrl}/internal/appointments/confirm-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        holdId,
        paymentId: 'pay_internal_test_1',
        razorpayOrderId: 'order_rzp_1',
        razorpayPaymentId: 'pay_rzp_1',
        amount: 200,
        currency: 'INR',
      }),
    });
    const confirm2Data = await confirm2.json();
    assert.equal(confirm2.status, 200);
    assert.equal(confirm2Data.alreadyConfirmed, true);
    assert.equal(confirm2Data.data._id, confirm1Data.data._id);
  });

  test('7. Hold Expiry & Late Payment Double-Booking Prevention', async () => {
    currentMockFee = 200;
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 200);
    const aliceHoldId = holdData.data.holdId;

    // Expire Alice's hold
    await SlotHold.findByIdAndUpdate(aliceHoldId, {
      $set: { expiresAt: new Date(Date.now() - 1000) },
    });

    // Checkout on expired hold must fail with 410
    const expiredCheckout = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${aliceHoldId}/checkout`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({ patientName: 'Alice Expired' }),
      }
    );
    assert.equal(expiredCheckout.status, 410);

    // Bob now holds the same slot (overwriting expired hold doc) and gets it confirmed
    const bobHoldRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
        patientName: 'Bob Winner',
      }),
    });
    assert.equal(bobHoldRes.status, 200);
    const bobHoldData = await bobHoldRes.json();

    const bobConfirm = await fetch(`${baseUrl}/internal/appointments/confirm-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        holdId: bobHoldData.data.holdId,
        paymentId: 'pay_bob_win',
        razorpayOrderId: 'order_bob_win',
        razorpayPaymentId: 'pay_rzp_bob_win',
        amount: 200,
        currency: 'INR',
      }),
    });
    assert.equal(bobConfirm.status, 201);

    // If a late payment arrives for Alice's old payment, slot is already booked -> 409 Conflict (triggers refund)
    const lateConfirm = await fetch(`${baseUrl}/internal/appointments/confirm-payment`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        holdId: aliceHoldId,
        paymentId: 'pay_alice_late',
        razorpayOrderId: 'order_alice_late',
        razorpayPaymentId: 'pay_rzp_alice_late',
        amount: 200,
        currency: 'INR',
      }),
    });
    assert.equal(lateConfirm.status, 409);
  });

  test('8. Concurrency Safety: simultaneous hold requests for the same slot', async () => {
    currentMockFee = 200;
    const CONCURRENT_SLOT = `${TEST_DATE_STR}T14:00:00.000Z`;

    const [res1, res2] = await Promise.all([
      fetch(`${baseUrl}/api/appointments/slots/hold`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${aliceToken}`,
        },
        body: JSON.stringify({
          doctorId: TEST_DOCTOR_ID,
          hospitalId: TEST_HOSPITAL_ID,
          date: CONCURRENT_SLOT,
        }),
      }),
      fetch(`${baseUrl}/api/appointments/slots/hold`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bobToken}`,
        },
        body: JSON.stringify({
          doctorId: TEST_DOCTOR_ID,
          hospitalId: TEST_HOSPITAL_ID,
          date: CONCURRENT_SLOT,
        }),
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [200, 409]);
  });
});
