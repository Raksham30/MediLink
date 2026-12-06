/**
 * Automated Test Suite for Review Eligibility & Completed Appointments Internal APIs
 *
 * Tests:
 * 1. Internal auth enforcement (401/403 without valid x-internal-secret)
 * 2. Validation (400 when patientId is missing)
 * 3. Eligible: completed paid appointment (with auto-populated completedAt)
 * 4. Eligible: completed free (Rs 0) appointment with no payment record
 * 5. Eligible fallback: completed appointment missing completedAt uses updatedAt/date
 * 6. Ineligible: upcoming (scheduled)
 * 7. Ineligible: cancelled
 * 8. Ineligible: no-show
 * 9. Ineligible: pending payment (pending status or paid-tier amount without paymentId)
 * 10. Ineligible: expired slot hold
 * 11. Ineligible: consultation in progress (status in_progress or consultationFinalized=false)
 * 12. Ineligible: wrong owner (does not leak appointment details)
 * 13. Ineligible: not found (non-existent and malformed IDs)
 * 14. Paginated completed appointments list (most recent first, no clinical data)
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const SlotHold = require('../src/models/SlotHold');

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const PATIENT_A = `test-review-patient-a-${RUN_ID}`;
const PATIENT_B = `test-review-patient-b-${RUN_ID}`;
const DOCTOR_1 = `test-review-doc-1-${RUN_ID}`;
const HOSPITAL_1 = `test-review-hosp-1-${RUN_ID}`;

let server;
let baseUrl;

const createdAppointmentIds = [];
const createdHoldIds = [];

async function callInternal(endpoint, { secret = INTERNAL_SECRET } = {}) {
  const headers = {};
  if (secret !== null) {
    headers['x-internal-secret'] = secret;
  }
  const res = await fetch(`${baseUrl}${endpoint}`, { headers });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (createdAppointmentIds.length > 0) {
    await Appointment.deleteMany({ _id: { $in: createdAppointmentIds } });
  }
  if (createdHoldIds.length > 0) {
    await SlotHold.deleteMany({ _id: { $in: createdHoldIds } });
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Appointment Service — Review Eligibility Internal APIs', () => {
  test('1. Rejects missing or invalid internal secret', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();

    const missing = await callInternal(
      `/internal/appointments/${fakeId}/review-eligibility?patientId=${PATIENT_A}`,
      { secret: null }
    );
    assert.equal(missing.status, 401);

    const wrong = await callInternal(
      `/internal/appointments/${fakeId}/review-eligibility?patientId=${PATIENT_A}`,
      { secret: 'wrong-secret' }
    );
    assert.equal(wrong.status, 403);
  });

  test('2. Returns 400 when patientId is missing', async () => {
    const fakeId = new mongoose.Types.ObjectId().toString();
    const res = await callInternal(`/internal/appointments/${fakeId}/review-eligibility`);
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  test('3. Eligible: completed paid appointment with auto-populated completedAt', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      patientName: 'Alice',
      issueDescription: 'Private clinical notes that must not leak',
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-01T10:00:00.000Z'),
      status: 'completed',
      paymentStatus: 'paid',
      amount: 50000,
      paymentId: `pay_test_${RUN_ID}_1`,
      razorpayPaymentId: `rzp_test_${RUN_ID}_1`,
      paidAt: new Date('2026-10-01T09:00:00.000Z'),
    });
    createdAppointmentIds.push(appt._id);

    assert.ok(appt.completedAt, 'pre-save hook should auto-populate completedAt');

    const { status, body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(status, 200);
    assert.equal(body.data.eligible, true);
    assert.equal(body.data.reason, null);
    assert.equal(body.data.appointmentId, String(appt._id));
    assert.equal(body.data.patientId, PATIENT_A);
    assert.equal(body.data.doctorId, DOCTOR_1);
    assert.equal(body.data.hospitalId, HOSPITAL_1);
    assert.equal(body.data.status, 'completed');
    assert.equal(body.data.consultationFinalized, true);
    assert.ok(body.data.completedAt);
    assert.ok(body.data.appointmentDate);
    assert.equal(body.data.issueDescription, undefined);
  });

  test('4. Eligible: completed free (Rs 0) booking without payment record', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-02T10:00:00.000Z'),
      status: 'completed',
      paymentStatus: 'paid',
      amount: 0,
      paymentId: null,
      razorpayPaymentId: null,
    });
    createdAppointmentIds.push(appt._id);

    const { status, body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(status, 200);
    assert.equal(body.data.eligible, true);
    assert.equal(body.data.reason, null);
  });

  test('5. Backward compatibility: completed appointment missing completedAt uses fallback', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-03T10:00:00.000Z'),
      status: 'completed',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(appt._id);

    // Simulate legacy record missing completedAt
    await Appointment.updateOne({ _id: appt._id }, { $unset: { completedAt: '' } });

    const { status, body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(status, 200);
    assert.equal(body.data.eligible, true);
    assert.ok(body.data.completedAt, 'completedAt fallback should be returned');
  });

  test('6. Ineligible: upcoming (scheduled) appointment', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date(Date.now() + 86400000),
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(appt._id);

    const { body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(body.data.eligible, false);
    assert.equal(body.data.reason, 'upcoming');
  });

  test('7. Ineligible: cancelled appointment', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-04T10:00:00.000Z'),
      status: 'cancelled',
      paymentStatus: 'refunded',
      amount: 200,
    });
    createdAppointmentIds.push(appt._id);

    const { body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(body.data.eligible, false);
    assert.equal(body.data.reason, 'cancelled');
  });

  test('8. Ineligible: no-show appointment', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-05T10:00:00.000Z'),
      status: 'no_show',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(appt._id);

    const { body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(body.data.eligible, false);
    assert.equal(body.data.reason, 'no_show');
  });

  test('9. Ineligible: pending payment (pending status and unconfirmed paid amount)', async () => {
    const pendingScheduled = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-06T10:00:00.000Z'),
      status: 'scheduled',
      paymentStatus: 'pending',
      amount: 500,
    });
    createdAppointmentIds.push(pendingScheduled._id);

    const res1 = await callInternal(
      `/internal/appointments/${pendingScheduled._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(res1.body.data.eligible, false);
    assert.equal(res1.body.data.reason, 'pending_payment');

    // Paid amount (> 0) that never went through confirm-payment (no paymentId/razorpayPaymentId)
    const unconfirmedPaid = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-07T10:00:00.000Z'),
      status: 'completed',
      paymentStatus: 'paid',
      amount: 500,
      paymentId: null,
      razorpayPaymentId: null,
    });
    createdAppointmentIds.push(unconfirmedPaid._id);

    const res2 = await callInternal(
      `/internal/appointments/${unconfirmedPaid._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(res2.body.data.eligible, false);
    assert.equal(res2.body.data.reason, 'pending_payment');
  });

  test('10. Ineligible: expired slot hold', async () => {
    const expiredHold = await SlotHold.create({
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      patientId: PATIENT_A,
      date: new Date('2026-10-08T10:00:00.000Z'),
      expiresAt: new Date(Date.now() - 60000),
      status: 'expired',
      amount: 200,
    });
    createdHoldIds.push(expiredHold._id);

    const { body } = await callInternal(
      `/internal/appointments/${expiredHold._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(body.data.eligible, false);
    assert.equal(body.data.reason, 'expired_slot_hold');
  });

  test('11. Ineligible: consultation in progress', async () => {
    const inProgress = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-09T10:00:00.000Z'),
      status: 'in_progress',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(inProgress._id);

    const res1 = await callInternal(
      `/internal/appointments/${inProgress._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(res1.body.data.eligible, false);
    assert.equal(res1.body.data.reason, 'consultation_in_progress');

    const unfinalized = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-10T10:00:00.000Z'),
      status: 'completed',
      consultationFinalized: false,
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(unfinalized._id);

    const res2 = await callInternal(
      `/internal/appointments/${unfinalized._id}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(res2.body.data.eligible, false);
    assert.equal(res2.body.data.reason, 'consultation_in_progress');
  });

  test('12. Ineligible: wrong owner', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_A,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-11T10:00:00.000Z'),
      status: 'completed',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(appt._id);

    const { body } = await callInternal(
      `/internal/appointments/${appt._id}/review-eligibility?patientId=${PATIENT_B}`
    );
    assert.equal(body.data.eligible, false);
    assert.equal(body.data.reason, 'wrong_owner');
    assert.equal(body.data.patientId, null);
    assert.equal(body.data.doctorId, null);
  });

  test('13. Ineligible: not found (non-existent and malformed IDs)', async () => {
    const nonExistent = new mongoose.Types.ObjectId().toString();
    const res1 = await callInternal(
      `/internal/appointments/${nonExistent}/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(res1.body.data.eligible, false);
    assert.equal(res1.body.data.reason, 'not_found');

    const res2 = await callInternal(
      `/internal/appointments/not-a-valid-id/review-eligibility?patientId=${PATIENT_A}`
    );
    assert.equal(res2.body.data.eligible, false);
    assert.equal(res2.body.data.reason, 'not_found');
  });

  test('14. Paginated completed appointments list sorted most recent first without clinical data', async () => {
    const older = await Appointment.create({
      patientId: PATIENT_B,
      issueDescription: 'Sensitive symptom note 1',
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-12T10:00:00.000Z'),
      status: 'completed',
      completedAt: new Date('2026-10-12T10:30:00.000Z'),
      paymentStatus: 'paid',
      amount: 0,
    });
    const newer = await Appointment.create({
      patientId: PATIENT_B,
      issueDescription: 'Sensitive symptom note 2',
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-15T10:00:00.000Z'),
      status: 'completed',
      completedAt: new Date('2026-10-15T10:30:00.000Z'),
      paymentStatus: 'paid',
      amount: 200,
      paymentId: `pay_test_${RUN_ID}_2`,
    });
    const scheduled = await Appointment.create({
      patientId: PATIENT_B,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-10-20T10:00:00.000Z'),
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(older._id, newer._id, scheduled._id);

    const page1 = await callInternal(
      `/internal/appointments/patients/${PATIENT_B}/completed?page=1&limit=1`
    );
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data.items.length, 1);
    assert.equal(page1.body.data.items[0].appointmentId, String(newer._id));
    assert.equal(page1.body.data.items[0].eligible, true);
    assert.equal(page1.body.data.items[0].issueDescription, undefined);
    assert.equal(page1.body.data.pagination.total, 2);
    assert.equal(page1.body.data.pagination.hasMore, true);

    const page2 = await callInternal(
      `/internal/appointments/patients/${PATIENT_B}/completed?page=2&limit=1`
    );
    assert.equal(page2.status, 200);
    assert.equal(page2.body.data.items.length, 1);
    assert.equal(page2.body.data.items[0].appointmentId, String(older._id));
    assert.equal(page2.body.data.pagination.hasMore, false);
  });
});
