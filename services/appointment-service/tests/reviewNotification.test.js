/**
 * Automated Test Suite for Phase 3 REVIEW_REQUEST Notification Integration
 *
 * Tests:
 * 1. Finalizing an appointment creates REVIEW_REQUEST notification with exact title, message, actionLabel, and payload
 * 2. Idempotency: retrying finalization (doctor route & internal finalize) creates no duplicate notifications
 * 3. Failure isolation: notification failure does not block or roll back consultation completion
 * 4. Marking REVIEW_REQUEST as read & actioned via POST /internal/appointments/:appointmentId/review-submitted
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
const Notification = require('../src/models/Notification');
const notificationService = require('../src/services/notificationService');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const createToken = (userId, role = 'doctor') =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const PATIENT_1 = `test-rev-notif-pat-${RUN_ID}`;
const DOCTOR_1 = `test-rev-notif-doc-${RUN_ID}`;
const HOSPITAL_1 = `test-rev-notif-hosp-${RUN_ID}`;

const doctorToken = createToken(DOCTOR_1, 'doctor');
const patientToken = createToken(PATIENT_1, 'patient');

let server;
let baseUrl;
const createdAppointmentIds = [];

async function reqJson(method, urlPath, { token = null, internalSecret = null, body = undefined } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (internalSecret) headers['x-internal-secret'] = internalSecret;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, body: data };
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
    await Notification.deleteMany({ appointmentId: { $in: createdAppointmentIds } });
    await Appointment.deleteMany({ _id: { $in: createdAppointmentIds } });
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Appointment Service — REVIEW_REQUEST Notification Integration', () => {
  let apptId1;

  test('1. Finalizing appointment creates REVIEW_REQUEST notification with exact payload', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_1,
      patientName: 'Test Patient',
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-11-20T10:00:00.000Z'),
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 0,
    });
    apptId1 = appt._id;
    createdAppointmentIds.push(apptId1);

    // Patient cannot complete an appointment
    const forbidden = await reqJson('POST', `/api/appointments/${apptId1}/complete`, {
      token: patientToken,
    });
    assert.equal(forbidden.status, 403);

    const completed = await reqJson('POST', `/api/appointments/${apptId1}/complete`, {
      token: doctorToken,
    });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.data.status, 'completed');
    assert.equal(completed.body.data.consultationFinalized, true);
    assert.ok(completed.body.data.completedAt);

    const notifs = await Notification.find({
      appointmentId: apptId1,
      type: 'REVIEW_REQUEST',
    }).lean();

    assert.equal(notifs.length, 1);
    assert.equal(notifs[0].recipientId, PATIENT_1);
    assert.equal(notifs[0].title, 'How was your consultation?');
    assert.equal(
      notifs[0].message,
      'Your appointment has been completed. Share your experience by rating your doctor.'
    );
    assert.equal(notifs[0].actionLabel, 'Write a Review');
    assert.equal(notifs[0].details.appointmentId, String(apptId1));
    assert.equal(notifs[0].details.actionLabel, 'Write a Review');
    assert.equal(notifs[0].read, false);
    assert.equal(notifs[0].actioned, false);
  });

  test('2. Duplicate finalization retries never create duplicate REVIEW_REQUEST notifications', async () => {
    const retry1 = await reqJson('PATCH', `/api/appointments/${apptId1}/complete`, {
      token: doctorToken,
    });
    assert.equal(retry1.status, 200);

    const retry2 = await reqJson(
      'POST',
      `/internal/appointments/${apptId1}/finalize`,
      { internalSecret: INTERNAL_SECRET }
    );
    assert.equal(retry2.status, 200);

    const count = await Notification.countDocuments({
      appointmentId: apptId1,
      type: 'REVIEW_REQUEST',
    });
    assert.equal(count, 1);
  });

  test('3. Notification failure never blocks or rolls back consultation completion', async () => {
    const appt = await Appointment.create({
      patientId: PATIENT_1,
      doctorId: DOCTOR_1,
      hospitalId: HOSPITAL_1,
      date: new Date('2026-11-21T10:00:00.000Z'),
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 0,
    });
    createdAppointmentIds.push(appt._id);

    const origSend = notificationService.sendReviewRequestNotification;
    notificationService.sendReviewRequestNotification = async () => {
      throw new Error('Simulated notification gateway failure');
    };

    try {
      const res = await reqJson('POST', `/api/appointments/${appt._id}/complete`, {
        token: doctorToken,
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.status, 'completed');
      assert.equal(res.body.data.consultationFinalized, true);

      const persisted = await Appointment.findById(appt._id).lean();
      assert.equal(persisted.status, 'completed');
      assert.ok(persisted.completedAt);
    } finally {
      notificationService.sendReviewRequestNotification = origSend;
    }
  });

  test('4. Submitting a review marks REVIEW_REQUEST notification as read and actioned', async () => {
    const res = await reqJson(
      'POST',
      `/internal/appointments/${apptId1}/review-submitted`,
      {
        internalSecret: INTERNAL_SECRET,
        body: { patientId: PATIENT_1 },
      }
    );
    assert.equal(res.status, 200);
    assert.equal(res.body.data.updated, true);

    const notif = await Notification.findOne({
      appointmentId: apptId1,
      type: 'REVIEW_REQUEST',
    }).lean();
    assert.equal(notif.read, true);
    assert.ok(notif.readAt);
    assert.equal(notif.actioned, true);
    assert.ok(notif.actionedAt);
  });
});
