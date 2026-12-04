/**
 * Automated Test Suite for Appointment Lifecycle & Doctor Check-In
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');
const { createServer } = require('node:http');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Appointment = require('../src/models/Appointment');
const consultationClient = require('../src/services/consultationClient');

let server;
let baseUrl;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const createToken = (userId, role) =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const PREFIX = 'lifecycle-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
const DOC_1 = `${PREFIX}-doc-1`;
const DOC_2 = `${PREFIX}-doc-2`;
const PATIENT_1 = `${PREFIX}-pat-1`;
const HOSP_1 = `${PREFIX}-hosp-1`;

const doc1Token = createToken(DOC_1, 'doctor');
const doc2Token = createToken(DOC_2, 'doctor');
const pat1Token = createToken(PATIENT_1, 'patient');

const origInitialize = consultationClient.initializeConsultation;
let initCalls = 0;

before(async () => {
  consultationClient.initializeConsultation = async ({ appointmentId }) => {
    initCalls += 1;
    return { _id: `cons_${appointmentId}`, appointmentId, status: 'DRAFT' };
  };

  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  await Appointment.syncIndexes();

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  consultationClient.initializeConsultation = origInitialize;
  try {
    await Appointment.deleteMany({ doctorId: { $in: [DOC_1, DOC_2] } });
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

test('Review eligibility requires ownership, genuine booking and an independently finalized consultation', async () => {
  const patientId = String(new mongoose.Types.ObjectId());
  const consultationId = String(new mongoose.Types.ObjectId());
  const date = new Date();
  const fixture = {
    patientId, doctorId: DOC_1, hospitalId: HOSP_1, date, consultationId,
    status: 'completed', completedAt: date, completedBy: DOC_1, checkedInAt: date,
    paymentStatus: 'paid', amount: 0, paidAt: date,
  };
  const records = await Appointment.create([
    fixture, { ...fixture, status: 'scheduled' }, { ...fixture, status: 'no_show' },
    { ...fixture, status: 'cancelled' }, { ...fixture, status: 'in_progress', date: new Date(date.getTime() - 3600000) },
    { ...fixture, paymentStatus: 'pending' }, { ...fixture, paidAt: null },
    { ...fixture, date: new Date(date.getTime() - 86400000) },
  ]);
  const eligibleId = String(records[0]._id);
  const previousUrl = process.env.CONSULTATION_SERVICE_URL;
  const previousSecret = process.env.INTERNAL_SERVICE_SECRET;
  process.env.INTERNAL_SERVICE_SECRET = INTERNAL_SECRET;
  const upstream = createServer((req, res) => {
    assert.equal(req.url, '/internal/consultations/review-verification');
    assert.equal(req.headers['x-internal-secret'], INTERNAL_SECRET);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ data: [{ appointmentId: eligibleId, doctorId: DOC_1, consultationId }] }));
  });
  await new Promise((resolve) => upstream.listen(0, resolve));
  process.env.CONSULTATION_SERVICE_URL = 'http://localhost:' + upstream.address().port;
  try {
    const headers = { 'x-internal-secret': INTERNAL_SECRET };
    const path = baseUrl + '/internal/appointments/';
    const query = '?patientId=' + patientId;
    const unauthorized = await fetch(path + 'review-eligibility' + query);
    assert.equal(unauthorized.status, 401);
    const response = await fetch(path + 'review-eligibility' + query, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data.map((item) => item.appointmentId), [eligibleId]);
    const one = await fetch(path + eligibleId + '/review-eligibility?patientId=' + new mongoose.Types.ObjectId(), { headers });
    assert.deepEqual((await one.json()).data, []);
  } finally {
    await new Promise((resolve) => upstream.close(resolve));
    if (previousUrl === undefined) delete process.env.CONSULTATION_SERVICE_URL;
    else process.env.CONSULTATION_SERVICE_URL = previousUrl;
    if (previousSecret === undefined) delete process.env.INTERNAL_SERVICE_SECRET;
    else process.env.INTERNAL_SERVICE_SECRET = previousSecret;
  }
});

describe('Appointment Lifecycle & Check-In Module', () => {
  test('1. Eligible confirmed paid & free appointments allow assigned doctor check-in idempotently', async () => {
    const now = Date.now();
    const eligiblePaid = await Appointment.create({
      patientId: PATIENT_1,
      patientName: 'Pat Paid',
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      date: new Date(now - 5 * 60 * 1000), // started 5 mins ago
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 200,
    });

    // Another doctor cannot check in
    const wrongDoc = await fetch(`${baseUrl}/api/appointments/${eligiblePaid._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc2Token}` },
    });
    assert.equal(wrongDoc.status, 403);

    // Patient cannot check in as doctor
    const patTry = await fetch(`${baseUrl}/api/appointments/${eligiblePaid._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pat1Token}` },
    });
    assert.equal(patTry.status, 403);

    // Assigned doctor checks in
    const c1 = await fetch(`${baseUrl}/api/appointments/${eligiblePaid._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    const d1 = await c1.json();
    assert.equal(c1.status, 200);
    assert.equal(d1.data.appointment.status, 'in_progress');
    assert.ok(d1.data.consultationId);
    assert.ok(d1.data.appointment.checkedInAt);

    // Repeated check-in is idempotent and does not re-initialize
    const beforeCalls = initCalls;
    const c2 = await fetch(`${baseUrl}/api/appointments/${eligiblePaid._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    const d2 = await c2.json();
    assert.equal(c2.status, 200);
    assert.equal(d2.alreadyStarted, true);
    assert.equal(d2.data.consultationId, d1.data.consultationId);
    assert.equal(initCalls, beforeCalls);

    // Free confirmed appointment is also eligible
    const eligibleFree = await Appointment.create({
      patientId: PATIENT_1,
      patientName: 'Pat Free',
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      date: new Date(now - 2 * 60 * 1000),
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 0,
    });
    const cFree = await fetch(`${baseUrl}/api/appointments/${eligibleFree._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    assert.equal(cFree.status, 200);
  });

  test('2. Future, unpaid, cancelled, expired-grace, and completed appointments cannot start', async () => {
    const now = Date.now();
    const futureAppt = await Appointment.create({
      patientId: PATIENT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      date: new Date(now + 3 * 60 * 60 * 1000),
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 200,
    });
    const rFuture = await fetch(`${baseUrl}/api/appointments/${futureAppt._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    assert.equal(rFuture.status, 400);

    const unpaidAppt = await Appointment.create({
      patientId: PATIENT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      date: new Date(now - 5 * 60 * 1000),
      status: 'scheduled',
      paymentStatus: 'pending',
      amount: 200,
    });
    const rUnpaid = await fetch(`${baseUrl}/api/appointments/${unpaidAppt._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    assert.equal(rUnpaid.status, 402);

    const cancelledAppt = await Appointment.create({
      patientId: PATIENT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      date: new Date(now - 4 * 60 * 1000),
      status: 'cancelled',
      paymentStatus: 'paid',
      amount: 200,
    });
    const rCancel = await fetch(`${baseUrl}/api/appointments/${cancelledAppt._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    assert.equal(rCancel.status, 409);

    const expiredGraceAppt = await Appointment.create({
      patientId: PATIENT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      date: new Date(now - 5 * 60 * 60 * 1000), // 5 hours ago (> 30m + 60m grace)
      status: 'scheduled',
      paymentStatus: 'paid',
      amount: 200,
    });
    const rGrace = await fetch(`${baseUrl}/api/appointments/${expiredGraceAppt._id}/check-in`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    assert.equal(rGrace.status, 400);

    // Mark expiredGraceAppt as no_show, then verify completion transition is blocked
    const rNoShow = await fetch(`${baseUrl}/api/appointments/${expiredGraceAppt._id}/no-show`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    assert.equal(rNoShow.status, 200);

    const rCompleteNoShow = await fetch(
      `${baseUrl}/internal/appointments/${expiredGraceAppt._id}/consultation-completed`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-internal-secret': INTERNAL_SECRET,
        },
        body: JSON.stringify({ consultationId: 'c1', doctorId: DOC_1 }),
      }
    );
    assert.equal(rCompleteNoShow.status, 409);
  });
});
