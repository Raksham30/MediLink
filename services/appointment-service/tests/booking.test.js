/**
 * Automated Test Suite for MediLink Patient Appointment Booking Module
 *
 * Tests:
 * 1. Slot Discovery & Statuses
 * 2. 5-Minute Temporary Slot Hold
 * 3. Preventing Conflicting Holds by Other Patients
 * 4. Slot Hold Release & Immediate Re-availability
 * 5. Confirmed Appointment Creation via Valid Hold
 * 6. Preventing Booking of Already Occupied Slots
 * 7. Hold Expiry Enforcement (expired hold cannot complete booking; slot is freed)
 * 8. Concurrent Slot Hold / Booking Safety
 */

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');

let server;
let baseUrl;

const TEST_DOCTOR_ID = 'test-doc-' + Date.now();
const TEST_HOSPITAL_ID = 'test-hosp-' + Date.now();
const PATIENT_ALICE = 'test-patient-alice-' + Date.now();
const PATIENT_BOB = 'test-patient-bob-' + Date.now();

// A future date for testing (30 days from now)
const futureDateObj = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const TEST_DATE_STR = futureDateObj.toISOString().split('T')[0];
const TEST_SLOT_DATETIME = `${TEST_DATE_STR}T10:00:00.000Z`;
const TEST_SLOT_DATETIME_2 = `${TEST_DATE_STR}T11:00:00.000Z`;

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }

  // Ensure indexes are built
  await Appointment.syncIndexes();
  await SlotHold.syncIndexes();

  // Start temporary HTTP test server on an ephemeral port
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const port = server.address().port;
      baseUrl = `http://localhost:${port}`;
      resolve();
    });
  });
});

after(async () => {
  // Clean up test data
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

describe('Patient Appointment Booking Module', () => {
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

  test('2. 10-Minute Temporary Hold: Patient Alice places a hold on an available slot', async () => {
    const res = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.ok(data.data.holdId);
    assert.equal(data.data.patientId, PATIENT_ALICE);
    assert.equal(data.data.doctorId, TEST_DOCTOR_ID);
    assert.equal(data.data.expiresInSeconds, 600, 'Hold must last 10 minutes (600 seconds)');

    const expiresAt = new Date(data.data.expiresAt).getTime();
    const now = Date.now();
    assert.ok(expiresAt > now);
    assert.ok(expiresAt <= now + 601 * 1000);
  });

  test('3. Conflict Prevention: Patient Bob is prevented from holding or booking Alice held slot', async () => {
    // Attempt hold
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_BOB,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const holdData = await holdRes.json();

    assert.equal(holdRes.status, 409, 'Should return 409 Conflict for held slot');
    assert.equal(holdData.success, false);
    assert.match(holdData.message, /temporarily on hold by another patient/i);
    assert.ok(holdData.secondsRemaining > 0);

    // Attempt direct booking without Alice hold
    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_BOB,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const bookData = await bookRes.json();
    assert.equal(bookRes.status, 409);
    assert.equal(bookData.success, false);
    assert.match(bookData.message, /currently held by another patient/i);
  });

  test('4. Slot Hold Release: Alice releases her hold, enabling Bob to hold it immediately', async () => {
    // Look up Alice's hold
    const hold = await SlotHold.findOne({
      doctorId: TEST_DOCTOR_ID,
      patientId: PATIENT_ALICE,
      date: new Date(TEST_SLOT_DATETIME),
    });
    assert.ok(hold);

    // Release Alice's hold
    const releaseRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${hold._id}/release`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientId: PATIENT_ALICE }),
      }
    );
    const releaseData = await releaseRes.json();
    assert.equal(releaseRes.status, 200);
    assert.equal(releaseData.success, true);

    // Now Bob can hold the slot
    const bobHoldRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_BOB,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const bobHoldData = await bobHoldRes.json();
    assert.equal(bobHoldRes.status, 200);
    assert.equal(bobHoldData.success, true);
    assert.equal(bobHoldData.data.patientId, PATIENT_BOB);
  });

  test('5. Confirmed Booking: Bob completes booking using holdId with custom patient details', async () => {
    const hold = await SlotHold.findOne({
      doctorId: TEST_DOCTOR_ID,
      patientId: PATIENT_BOB,
      date: new Date(TEST_SLOT_DATETIME),
      status: 'held',
    });
    assert.ok(hold);

    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_BOB,
        patientName: 'Grandma Smith',
        issueDescription: 'Mild hypertension checkup',
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
        holdId: hold._id.toString(),
      }),
    });
    const bookData = await bookRes.json();

    assert.equal(bookRes.status, 201, 'Should create appointment with 201 Created');
    assert.equal(bookData.success, true);
    assert.equal(bookData.message, 'Appointment booked successfully');
    assert.equal(bookData.data.patientId, PATIENT_BOB, 'Booking account ID must match logged-in user');
    assert.equal(bookData.data.patientName, 'Grandma Smith', 'Patient name must be persisted');
    assert.equal(bookData.data.issueDescription, 'Mild hypertension checkup');
    assert.equal(bookData.data.doctorId, TEST_DOCTOR_ID);
    assert.equal(bookData.data.status, 'scheduled');
    assert.equal(bookData.data.paymentStatus, 'pending', 'Payment status must remain pending and separate from status');

    // Verify hold transitioned to 'confirmed' and saved patient details
    const updatedHold = await SlotHold.findById(hold._id);
    assert.equal(updatedHold.status, 'confirmed');
    assert.equal(updatedHold.patientName, 'Grandma Smith');
    assert.equal(updatedHold.issueDescription, 'Mild hypertension checkup');
  });

  test('6. Occupied Slot Protection: prevents booking or holding already booked slot', async () => {
    // Attempt hold on now-booked slot
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 409);
    assert.match(holdData.message, /already booked and unavailable/i);

    // Attempt direct booking on now-booked slot
    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME,
      }),
    });
    const bookData = await bookRes.json();
    assert.equal(bookRes.status, 409);
    assert.match(bookData.message, /already been booked/i);
  });

  test('7. Hold Expiry: expired hold cannot book, and slot is released for others', async () => {
    // Alice holds slot 2
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 200);
    const holdId = holdData.data.holdId;

    // Simulate hold expiration by setting expiresAt to the past
    await SlotHold.findByIdAndUpdate(holdId, {
      $set: { expiresAt: new Date(Date.now() - 1000) },
    });

    // Alice attempts to confirm booking with expired hold -> MUST FAIL
    const expiredBookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
        holdId: holdId,
      }),
    });
    const expiredBookData = await expiredBookRes.json();
    assert.equal(expiredBookRes.status, 410, 'Should return 410 Gone for expired hold');
    assert.match(expiredBookData.message, /hold has expired/i);

    // Verify appointment was NOT created
    const apptCheck = await Appointment.findOne({
      doctorId: TEST_DOCTOR_ID,
      date: new Date(TEST_SLOT_DATETIME_2),
    });
    assert.equal(apptCheck, null, 'Appointment should not be created with expired hold');

    // Bob can now immediately hold the slot that Alice let expire
    const bobHoldRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_BOB,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
      }),
    });
    const bobHoldData = await bobHoldRes.json();
    assert.equal(bobHoldRes.status, 200, 'Another patient can hold previously expired slot');
    assert.equal(bobHoldData.success, true);
  });

  test('8. Concurrency Safety: simultaneous hold requests for the same slot', async () => {
    const CONCURRENT_SLOT = `${TEST_DATE_STR}T14:00:00.000Z`;

    // Fire 2 simultaneous hold requests for Alice and Bob at the exact same moment
    const [res1, res2] = await Promise.all([
      fetch(`${baseUrl}/api/appointments/slots/hold`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: PATIENT_ALICE,
          doctorId: TEST_DOCTOR_ID,
          hospitalId: TEST_HOSPITAL_ID,
          date: CONCURRENT_SLOT,
        }),
      }),
      fetch(`${baseUrl}/api/appointments/slots/hold`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: PATIENT_BOB,
          doctorId: TEST_DOCTOR_ID,
          hospitalId: TEST_HOSPITAL_ID,
          date: CONCURRENT_SLOT,
        }),
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();

    // Exactly one should succeed with 200 and one should fail with 409
    assert.deepEqual(
      statuses,
      [200, 409],
      'One concurrent hold request must succeed (200) and one must be rejected (409)'
    );

    // Verify exactly one active hold exists in database for this slot
    const holds = await SlotHold.find({
      doctorId: TEST_DOCTOR_ID,
      date: new Date(CONCURRENT_SLOT),
      status: 'held',
    });
    assert.equal(holds.length, 1, 'Only exactly one active hold may exist for the slot');
  });

  test('9. Patient Name Validation: rejects empty or whitespace-only patient names', async () => {
    // Attempt appointment creation with whitespace-only patient name
    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        patientName: '    ',
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
      }),
    });
    const bookData = await bookRes.json();
    assert.equal(bookRes.status, 400, 'Should reject empty or whitespace-only patient name with 400');
    assert.match(bookData.message, /patient name is required/i);
  });

  test('10. Payment Checkout Integration Point: verifies hold and saves patient details without falsely reporting payment success', async () => {
    const CHECKOUT_SLOT = `${TEST_DATE_STR}T15:00:00.000Z`;

    // 1. Create a 10-minute hold for Alice
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: CHECKOUT_SLOT,
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 200);
    const holdId = holdData.data.holdId;

    // 2. Reject checkout if patientName is empty
    const emptyNameRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${holdId}/checkout`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: PATIENT_ALICE,
          patientName: '   ',
        }),
      }
    );
    assert.equal(emptyNameRes.status, 400);

    // 3. Call checkout integration point with valid custom patient details
    const checkoutRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${holdId}/checkout`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: PATIENT_ALICE,
          patientName: 'Little Timmy (Child)',
          issueDescription: 'Seasonal allergies and runny nose',
        }),
      }
    );
    const checkoutData = await checkoutRes.json();

    assert.equal(checkoutRes.status, 200);
    assert.equal(checkoutData.success, true);
    assert.equal(checkoutData.paymentGatewayConfigured, false, 'Must indicate gateway is not yet configured');
    assert.equal(checkoutData.code, 'PAYMENT_GATEWAY_NOT_CONFIGURED');
    assert.equal(checkoutData.data.patientId, PATIENT_ALICE, 'Booking account ID preserved');
    assert.equal(checkoutData.data.patientName, 'Little Timmy (Child)', 'Custom patient name saved');
    assert.equal(checkoutData.data.issueDescription, 'Seasonal allergies and runny nose');
    assert.equal(checkoutData.data.paymentStatus, 'pending');

    // 4. Verify no false appointment was confirmed in Appointment collection
    const unconfirmedAppt = await Appointment.findOne({
      doctorId: TEST_DOCTOR_ID,
      date: new Date(CHECKOUT_SLOT),
    });
    assert.equal(unconfirmedAppt, null, 'No appointment should be confirmed before payment completes');
  });

  test('11. Checkout Hold Expiry: checkout endpoint rejects expired holds', async () => {
    const EXPIRED_CHECKOUT_SLOT = `${TEST_DATE_STR}T16:00:00.000Z`;

    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: EXPIRED_CHECKOUT_SLOT,
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 200);
    const holdId = holdData.data.holdId;

    // Simulate hold expiration
    await SlotHold.findByIdAndUpdate(holdId, {
      $set: { expiresAt: new Date(Date.now() - 5000) },
    });

    const expiredCheckoutRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${holdId}/checkout`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: PATIENT_ALICE,
          patientName: 'Expired Patient',
        }),
      }
    );
    assert.equal(expiredCheckoutRes.status, 410, 'Must return 410 Gone for expired checkout');
  });

  test('12. Complete Free Booking from Checkout: saves appointment through existing backend, preserves patient details, and prevents double-booking', async () => {
    const FREE_BOOKING_SLOT = `${TEST_DATE_STR}T14:30:00.000Z`;

    // 1. Place hold
    const holdRes = await fetch(`${baseUrl}/api/appointments/slots/hold`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: FREE_BOOKING_SLOT,
      }),
    });
    const holdData = await holdRes.json();
    assert.equal(holdRes.status, 200);
    const holdId = holdData.data.holdId;

    // 2. Checkout hold
    const checkoutRes = await fetch(
      `${baseUrl}/api/appointments/slots/hold/${holdId}/checkout`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: PATIENT_ALICE,
          patientName: 'Jane Doe (Sister)',
          issueDescription: 'Routine wellness consultation',
        }),
      }
    );
    const checkoutData = await checkoutRes.json();
    assert.equal(checkoutRes.status, 200);
    assert.equal(checkoutData.paymentGatewayConfigured, false);

    // 3. Confirm Free Booking via existing backend
    const confirmRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_ALICE,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: FREE_BOOKING_SLOT,
        holdId: holdId,
        patientName: 'Jane Doe (Sister)',
        issueDescription: 'Routine wellness consultation',
      }),
    });
    const confirmData = await confirmRes.json();
    assert.equal(confirmRes.status, 201, 'Appointment must be created with 201');
    assert.equal(confirmData.success, true);
    assert.equal(confirmData.data.patientName, 'Jane Doe (Sister)', 'Patient details must be preserved');
    assert.equal(confirmData.data.issueDescription, 'Routine wellness consultation');
    assert.equal(confirmData.data.status, 'scheduled');
    assert.equal(confirmData.data.paymentStatus, 'pending');

    // 4. Verify hold transitioned to confirmed
    const updatedHold = await SlotHold.findById(holdId);
    assert.equal(updatedHold.status, 'confirmed');

    // 5. Prevent double booking of the same slot
    const doubleBookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientId: PATIENT_BOB,
        doctorId: TEST_DOCTOR_ID,
        hospitalId: TEST_HOSPITAL_ID,
        date: FREE_BOOKING_SLOT,
      }),
    });
    assert.equal(doubleBookRes.status, 409, 'Double booking must return 409 Conflict');
  });
});

