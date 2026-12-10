/**
 * Automated Test Suite for MediLink Appointment Cancellation Module
 *
 * Verifies:
 * 1. Valid cancellation by Patient (status update, reason persisted, slot released, event generated)
 * 2. Valid cancellation by Doctor (assigned doctor authorization, initiator role tracked)
 * 3. Rejection of missing, empty, or whitespace-only cancellation reasons (400 Bad Request)
 * 4. Backend authorization: rejection of unauthorized users (403 Forbidden for wrong patient or wrong doctor)
 * 5. Rejection of unauthenticated cancellation attempts (401 Unauthorized)
 * 6. Prevention of duplicate cancellation requests and status conflicts (409 Conflict)
 * 7. Slot re-availability: verifying cancelled appointment's slot becomes immediately available and bookable
 * 8. Member 3 Notification contract: verifying cancellation event contract and API endpoint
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
const originalResolvePricing = hospitalClient.resolveDoctorPricing;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const TEST_DOCTOR_1 = 'test-doc-cancel-1-' + Date.now();
const TEST_DOCTOR_2 = 'test-doc-cancel-2-' + Date.now();
const TEST_HOSPITAL_ID = 'test-hosp-cancel-' + Date.now();
const PATIENT_ALICE = 'test-patient-alice-' + Date.now();
const PATIENT_BOB = 'test-patient-bob-' + Date.now();
const PATIENT_CHARLIE = 'test-patient-charlie-' + Date.now();

// 45 days in future
const futureDateObj = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000);
const TEST_DATE_STR = futureDateObj.toISOString().split('T')[0];
const TEST_SLOT_DATETIME_1 = `${TEST_DATE_STR}T09:00:00.000Z`;
const TEST_SLOT_DATETIME_2 = `${TEST_DATE_STR}T10:00:00.000Z`;
const TEST_SLOT_DATETIME_3 = `${TEST_DATE_STR}T11:00:00.000Z`;

const createToken = (userId, role) => {
  return jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });
};

before(async () => {
  hospitalClient.resolveDoctorPricing = async ({ hospitalId, categoryId, doctorId }) => ({
    hospitalId,
    hospitalName: 'Cancel Test Hospital',
    categoryName: categoryId || 'Cardiology',
    doctorId,
    doctorName: 'Dr. Cancel',
    specialization: categoryId || 'Cardiology',
    amount: 0,
    currency: 'INR',
    feeSource: 'hospital',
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
      $or: [
        { doctorId: { $in: [TEST_DOCTOR_1, TEST_DOCTOR_2] } },
        { patientId: { $in: [PATIENT_ALICE, PATIENT_BOB, PATIENT_CHARLIE] } },
      ],
    });
    await SlotHold.deleteMany({
      $or: [
        { doctorId: { $in: [TEST_DOCTOR_1, TEST_DOCTOR_2] } },
        { patientId: { $in: [PATIENT_ALICE, PATIENT_BOB, PATIENT_CHARLIE] } },
      ],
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

describe('Appointment Cancellation Module', () => {
  let aliceAppointmentId;
  let doctorAppointmentId;

  test('Setup: Create confirmed appointments for cancellation testing', async () => {
    const aliceToken = createToken(PATIENT_ALICE, 'patient');
    const bobToken = createToken(PATIENT_BOB, 'patient');

    // 1. Create appointment for Alice with Doctor 1 at 09:00 AM
    const resAlice = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        patientName: 'Alice Test',
        issueDescription: 'Routine cardiology checkup',
        doctorId: TEST_DOCTOR_1,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_1,
      }),
    });
    const dataAlice = await resAlice.json();
    assert.equal(resAlice.status, 201);
    assert.ok(dataAlice.data._id);
    aliceAppointmentId = dataAlice.data._id;

    // 2. Create appointment for Bob with Doctor 1 at 10:00 AM
    const resBob = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bobToken}`,
      },
      body: JSON.stringify({
        patientName: 'Bob Test',
        issueDescription: 'Followup consultation',
        doctorId: TEST_DOCTOR_1,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_2,
      }),
    });
    const dataBob = await resBob.json();
    assert.equal(resBob.status, 201);
    doctorAppointmentId = dataBob.data._id;

    // Check slot is initially booked
    const slotRes = await fetch(
      `${baseUrl}/api/appointments/slots?doctorId=${TEST_DOCTOR_1}&date=${TEST_DATE_STR}`
    );
    const slotData = await slotRes.json();
    const slot9 = slotData.data.slots.find((s) => s.datetime === TEST_SLOT_DATETIME_1);
    assert.equal(slot9.status, 'booked');
  });

  test('1. Reason Validation: rejects missing or whitespace-only cancellation reasons', async () => {
    const token = createToken(PATIENT_ALICE, 'patient');

    // Test missing reason
    const res1 = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });
    assert.equal(res1.status, 400);
    const data1 = await res1.json();
    assert.equal(data1.success, false);
    assert.match(data1.message, /cancellation reason is required/i);

    // Test whitespace-only reason
    const res2 = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ reason: '     \n\t   ' }),
    });
    assert.equal(res2.status, 400);
    const data2 = await res2.json();
    assert.equal(data2.success, false);
    assert.match(data2.message, /cannot be empty or whitespace/i);

    // Test reason too short
    const res3 = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ reason: 'no' }),
    });
    assert.equal(res3.status, 400);
  });

  test('2. Authorization: rejects unauthenticated requests with 401', async () => {
    const res = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Personal conflict' }),
    });
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /authentication required/i);
  });

  test('3. Authorization: rejects unauthorized patient attempting to cancel another patient appointment with 403', async () => {
    // Charlie trying to cancel Alice's appointment
    const charlieToken = createToken(PATIENT_CHARLIE, 'patient');

    const res = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${charlieToken}`,
      },
      body: JSON.stringify({ reason: 'Malicious cancellation attempt' }),
    });
    assert.equal(res.status, 403);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /forbidden.*not authorized/i);
  });

  test('4. Authorization: rejects unauthorized doctor attempting to cancel another doctor appointment with 403', async () => {
    // Doctor 2 trying to cancel Doctor 1's appointment
    const doc2Token = createToken(TEST_DOCTOR_2, 'doctor');

    const res = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc2Token}`,
      },
      body: JSON.stringify({ reason: 'Doctor conflict' }),
    });
    assert.equal(res.status, 403);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /forbidden.*not authorized/i);
  });

  test('5. Valid Cancellation by Patient: Alice cancels her appointment with valid reason', async () => {
    const aliceToken = createToken(PATIENT_ALICE, 'patient');
    const reasonText = 'Unexpected business trip on this day';

    const res = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ reason: reasonText }),
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.appointment.status, 'cancelled');
    assert.equal(data.data.appointment.cancellationReason, reasonText);
    assert.equal(data.data.appointment.cancelledBy, PATIENT_ALICE);
    assert.equal(data.data.appointment.cancelledByRole, 'patient');
    assert.ok(data.data.appointment.cancelledAt);

    // Verify cancellationEvent contract
    const event = data.data.cancellationEvent;
    assert.ok(event);
    assert.equal(event.eventType, 'APPOINTMENT_CANCELLED');
    assert.equal(event.appointmentId, aliceAppointmentId);
    assert.equal(event.doctorId, TEST_DOCTOR_1);
    assert.equal(event.patientId, PATIENT_ALICE);
    assert.equal(event.cancelledBy, PATIENT_ALICE);
    assert.equal(event.cancelledByRole, 'patient');
    assert.equal(event.reason, reasonText);
    assert.equal(event.recipients.length, 2);

    const docRecipient = event.recipients.find((r) => r.role === 'doctor');
    assert.equal(docRecipient.recipientId, TEST_DOCTOR_1);
    assert.equal(docRecipient.isInitiator, false);

    const patientRecipient = event.recipients.find((r) => r.role === 'patient');
    assert.equal(patientRecipient.recipientId, PATIENT_ALICE);
    assert.equal(patientRecipient.isInitiator, true);
  });

  test('6. Duplicate Cancellation Prevention: rejects duplicate cancellation request with 409 Conflict', async () => {
    const aliceToken = createToken(PATIENT_ALICE, 'patient');

    const res = await fetch(`${baseUrl}/api/appointments/${aliceAppointmentId}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ reason: 'Attempting duplicate cancellation' }),
    });

    assert.equal(res.status, 409);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /already been cancelled/i);
  });

  test('7. Slot Re-availability: cancelled appointment slot is now free and can be booked by Charlie', async () => {
    // Verify slot status in getAvailableSlots
    const slotRes = await fetch(
      `${baseUrl}/api/appointments/slots?doctorId=${TEST_DOCTOR_1}&date=${TEST_DATE_STR}`
    );
    const slotData = await slotRes.json();
    assert.equal(slotRes.status, 200);

    const slot9 = slotData.data.slots.find((s) => s.datetime === TEST_SLOT_DATETIME_1);
    assert.ok(slot9);
    assert.equal(slot9.status, 'available', 'Cancelled slot should now be reported as available');

    // Charlie can now book this exact slot
    const charlieToken = createToken(PATIENT_CHARLIE, 'patient');
    const bookRes = await fetch(`${baseUrl}/api/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${charlieToken}`,
      },
      body: JSON.stringify({
        patientName: 'Charlie Test',
        issueDescription: 'Ear ache consultation',
        doctorId: TEST_DOCTOR_1,
        hospitalId: TEST_HOSPITAL_ID,
        date: TEST_SLOT_DATETIME_1,
      }),
    });
    const bookData = await bookRes.json();
    assert.equal(bookRes.status, 201, 'Slot must be successfully bookable after cancellation');
    assert.equal(bookData.data.patientId, PATIENT_CHARLIE);
    assert.equal(bookData.data.status, 'scheduled');
  });

  test('8. Valid Cancellation by Doctor: Doctor 1 cancels Bob appointment', async () => {
    const docToken = createToken(TEST_DOCTOR_1, 'doctor');
    const doctorReason = 'Emergency surgery scheduled at hospital';

    const res = await fetch(`${baseUrl}/api/appointments/${doctorAppointmentId}/cancel`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${docToken}`,
      },
      body: JSON.stringify({ reason: doctorReason }),
    });

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.appointment.status, 'cancelled');
    assert.equal(data.data.appointment.cancellationReason, doctorReason);
    assert.equal(data.data.appointment.cancelledBy, TEST_DOCTOR_1);
    assert.equal(data.data.appointment.cancelledByRole, 'doctor');

    // In notification event, doctor is now the initiator
    const event = data.data.cancellationEvent;
    assert.equal(event.cancelledByRole, 'doctor');
    const docRecipient = event.recipients.find((r) => r.role === 'doctor');
    assert.equal(docRecipient.isInitiator, true);
    const patRecipient = event.recipients.find((r) => r.role === 'patient');
    assert.equal(patRecipient.isInitiator, false);
  });

  test('9. Notification API Contract (Member 3): retrieval endpoints for cancellation events', async () => {
    const doctor1Token = createToken(TEST_DOCTOR_1, 'doctor');
    // 1. Single appointment cancellation event retrieval
    const resSingle = await fetch(
      `${baseUrl}/api/appointments/${aliceAppointmentId}/cancellation-event`,
      { headers: { Authorization: `Bearer ${doctor1Token}` } }
    );
    assert.equal(resSingle.status, 200);
    const dataSingle = await resSingle.json();
    assert.equal(dataSingle.success, true);
    assert.equal(dataSingle.data.appointmentId, aliceAppointmentId);
    assert.equal(dataSingle.data.eventType, 'APPOINTMENT_CANCELLED');
    assert.ok(dataSingle.data.recipients.length >= 2);

    // 2. Cancellation events listing for notification queue workers
    const resList = await fetch(`${baseUrl}/api/appointments/events/cancellations?limit=10`, {
      headers: { Authorization: `Bearer ${doctor1Token}` },
    });
    assert.equal(resList.status, 200);
    const dataList = await resList.json();
    assert.equal(dataList.success, true);
    assert.ok(Array.isArray(dataList.data));
    assert.ok(dataList.count >= 2);
    const foundAliceEvent = dataList.data.find((e) => e.appointmentId === aliceAppointmentId);
    assert.ok(foundAliceEvent, 'Alice cancellation event must be in events list');
  });
});
