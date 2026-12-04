/**
 * Automated Test Suite for MediLink Consultation Service
 *
 * Tests:
 * - Draft initialization (idempotent), saving, restoration, optimistic concurrency conflict
 * - Validation (required symptoms, prescription completeness, optional vitals, no medication, follow-up date)
 * - Completion & idempotency + outbox recovery when Appointment Service is temporarily unavailable
 * - Controlled amendment preserving history & incrementing version
 * - Strict authorization (doctor, patient, admin, unauthenticated, internal secret)
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';

const app = require('../src/app');
const Consultation = require('../src/models/Consultation');
const FollowUpReminder = require('../src/models/FollowUpReminder');
const ConsultationAuditLog = require('../src/models/ConsultationAuditLog');
const OutboxEvent = require('../src/models/OutboxEvent');
const appointmentClient = require('../src/services/appointmentClient');
const hospitalClient = require('../src/services/hospitalClient');
const { runOutboxPass } = require('../src/jobs/outboxWorker');

let server;
let baseUrl;
let reviewNotificationFailure = false;
const reviewNotificationKeys = new Set();

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';
const INTERNAL_SECRET =
  process.env.INTERNAL_SERVICE_SECRET || 'medilink_internal_secret_key_2026';

const createToken = (userId, role) =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const PREFIX = 'constest-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
const DOC_1 = `${PREFIX}-doc-1`;
const DOC_2 = `${PREFIX}-doc-2`;
const PAT_1 = `${PREFIX}-pat-1`;
const PAT_2 = `${PREFIX}-pat-2`;
const ADMIN_1 = `${PREFIX}-admin-1`;
const HOSP_1 = `${PREFIX}-hosp-1`;
const APPT_1 = new mongoose.Types.ObjectId().toString();
const APPT_2 = new mongoose.Types.ObjectId().toString();

const doc1Token = createToken(DOC_1, 'doctor');
const doc2Token = createToken(DOC_2, 'doctor');
const pat1Token = createToken(PAT_1, 'patient');
const pat2Token = createToken(PAT_2, 'patient');
const adminToken = createToken(ADMIN_1, 'admin');

let appointmentCompletionFailMode = false;
let completedApptCalls = 0;
let notificationCalls = 0;

before(async () => {
  hospitalClient.getHospitalSummary = async () => ({
    hospitalName: 'MediLink General Hospital',
    timezone: 'Asia/Kolkata',
    doctorName: 'Dr. John Smith',
    doctorSpecialization: 'Cardiology',
  });

  appointmentClient.markConsultationCompleted = async (appointmentId) => {
    if (appointmentCompletionFailMode) {
      const err = new Error('Appointment Service unavailable');
      err.statusCode = 503;
      throw err;
    }
    completedApptCalls += 1;
    return { _id: appointmentId, status: 'completed' };
  };

  appointmentClient.createNotification = async (payload) => {
    if (payload.type === 'REVIEW_REQUEST') {
      reviewNotificationKeys.add(payload.deduplicationKey);
      if (reviewNotificationFailure) throw new Error('Review notification gateway unavailable');
    }
    notificationCalls += 1;
    return { _id: 'notif_' + notificationCalls, ...payload };
  };

  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/consultation-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }

  await Promise.all([
    Consultation.syncIndexes(),
    FollowUpReminder.syncIndexes(),
    OutboxEvent.syncIndexes(),
  ]);

  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  try {
    await Consultation.deleteMany({ doctorId: { $in: [DOC_1, DOC_2] } });
    await FollowUpReminder.deleteMany({ doctorId: { $in: [DOC_1, DOC_2] } });
    await ConsultationAuditLog.deleteMany({ appointmentId: { $in: [APPT_1, APPT_2] } });
    await OutboxEvent.deleteMany({ appointmentId: { $in: [APPT_1, APPT_2] } });
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Consultation Service Core & Security', () => {
  let cons1Id;

  test('1. Internal initialization requires secret and is idempotent on appointmentId', async () => {
    const unauth = await fetch(`${baseUrl}/internal/consultations/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appointmentId: APPT_1,
        patientId: PAT_1,
        doctorId: DOC_1,
        hospitalId: HOSP_1,
      }),
    });
    assert.equal(unauth.status, 401);

    const r1 = await fetch(`${baseUrl}/internal/consultations/initialize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        appointmentId: APPT_1,
        patientId: PAT_1,
        doctorId: DOC_1,
        hospitalId: HOSP_1,
        categoryId: 'Cardiology',
        appointmentSnapshot: {
          patientName: 'Alice Fictional',
          appointmentStartAt: new Date(Date.now() - 60000).toISOString(),
        },
      }),
    });
    const d1 = await r1.json();
    assert.equal(r1.status, 200);
    assert.equal(d1.data.status, 'DRAFT');
    cons1Id = d1.data._id;

    // Second initialize returns exact same consultation ID
    const r2 = await fetch(`${baseUrl}/internal/consultations/initialize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        appointmentId: APPT_1,
        patientId: PAT_1,
        doctorId: DOC_1,
        hospitalId: HOSP_1,
      }),
    });
    const d2 = await r2.json();
    assert.equal(d2.data._id, cons1Id);
  });

  test('2. Draft save, restoration, optimistic concurrency conflict, and authorization checks', async () => {
    // Another doctor cannot access or edit
    const otherDoc = await fetch(`${baseUrl}/api/consultations/${cons1Id}`, {
      headers: { Authorization: `Bearer ${doc2Token}` },
    });
    assert.equal(otherDoc.status, 403);

    // Patient cannot access unpublished draft
    const patDraft = await fetch(`${baseUrl}/api/consultations/patient/me/${cons1Id}`, {
      headers: { Authorization: `Bearer ${pat1Token}` },
    });
    assert.equal(patDraft.status, 403);

    // Admin cannot access clinical consultation
    const adminReq = await fetch(`${baseUrl}/api/consultations/${cons1Id}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminReq.status, 403);

    // Save draft v1 -> v2
    const saveRes = await fetch(`${baseUrl}/api/consultations/${cons1Id}/draft`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        version: 1,
        symptoms: 'Mild chest discomfort for 2 days',
        diagnosisStatus: 'PENDING',
        vitals: { temperature: 98.6, temperatureUnit: 'F', heartRate: 76 },
      }),
    });
    const saveData = await saveRes.json();
    assert.equal(saveRes.status, 200);
    assert.equal(saveData.data.version, 2);

    // Stale version fails with 409 VERSION_CONFLICT
    const staleRes = await fetch(`${baseUrl}/api/consultations/${cons1Id}/draft`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        version: 1,
        symptoms: 'Stale overwrite attempt',
      }),
    });
    assert.equal(staleRes.status, 409);

    // Restoration matches saved draft
    const getRes = await fetch(`${baseUrl}/api/consultations/appointment/${APPT_1}`, {
      headers: { Authorization: `Bearer ${doc1Token}` },
    });
    const getData = await getRes.json();
    assert.equal(getData.data.symptoms, 'Mild chest discomfort for 2 days');
    assert.equal(getData.data.vitals.heartRate, 76);
  });

  test('3. Validation rejects incomplete prescriptions & past follow-up dates, allows no-medication', async () => {
    const badMed = await fetch(`${baseUrl}/api/consultations/${cons1Id}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        symptoms: 'Headache',
        noMedicationPrescribed: false,
        prescriptions: [{ medicineName: 'Paracetamol', dosage: '', frequency: 'Once daily', duration: '3 days' }],
      }),
    });
    assert.equal(badMed.status, 400);

    const pastFollowUp = await fetch(`${baseUrl}/api/consultations/${cons1Id}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        symptoms: 'Headache',
        noMedicationPrescribed: true,
        followUp: { required: true, revisitDate: '2020-01-01' },
      }),
    });
    assert.equal(pastFollowUp.status, 400);
  });

  test('4. Completion, idempotency, patient access, and controlled amendment', async () => {
    const futureRevisit = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

    const comp1 = await fetch(`${baseUrl}/api/consultations/${cons1Id}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        symptoms: 'Mild chest discomfort for 2 days',
        diagnosis: 'Musculoskeletal chest wall strain',
        diagnosisStatus: 'PROVISIONAL',
        noMedicationPrescribed: false,
        prescriptions: [
          {
            medicineName: 'Ibuprofen',
            strength: '400 mg',
            dosage: '1 tablet',
            frequency: 'Twice daily',
            route: 'Oral',
            duration: '5 days',
            mealTiming: 'After food',
          },
        ],
        medicalAdvice: 'Rest and avoid heavy lifting.',
        followUp: {
          required: true,
          revisitDate: futureRevisit,
          reason: 'Re-evaluate symptoms',
        },
      }),
    });
    const cData1 = await comp1.json();
    assert.equal(comp1.status, 200);
    assert.equal(cData1.data.status, 'COMPLETED');
    assert.ok(cData1.data.publishedAt);

    // Repeated completion is idempotent
    const beforeCalls = completedApptCalls;
    const comp2 = await fetch(`${baseUrl}/api/consultations/${cons1Id}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({}),
    });
    const cData2 = await comp2.json();
    assert.equal(comp2.status, 200);
    assert.equal(cData2.alreadyCompleted, true);
    assert.equal(completedApptCalls, beforeCalls);

    // Owning patient can read record; other patient is rejected
    const pat1Get = await fetch(`${baseUrl}/api/consultations/patient/me/${cons1Id}`, {
      headers: { Authorization: `Bearer ${pat1Token}` },
    });
    assert.equal(pat1Get.status, 200);

    const pat2Get = await fetch(`${baseUrl}/api/consultations/patient/me/${cons1Id}`, {
      headers: { Authorization: `Bearer ${pat2Token}` },
    });
    assert.equal(pat2Get.status, 403);

    // Controlled amendment preserves original data & increments version
    const amendRes = await fetch(`${baseUrl}/api/consultations/${cons1Id}/amendments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        reason: 'Updated advice after reviewing ECG',
        medicalAdvice: 'Rest, avoid heavy lifting, and hydrate well.',
      }),
    });
    const amendData = await amendRes.json();
    assert.equal(amendRes.status, 200);
    assert.equal(amendData.data.version, cData1.data.version + 1);
    assert.equal(amendData.data.amendments.length, 1);
    assert.equal(amendData.data.amendments[0].previousData.medicalAdvice, 'Rest and avoid heavy lifting.');
  });

  test('5. Partial failure recovery: Appointment Service outage keeps FINALIZING and outboxWorker recovers', async () => {
    const initRes = await fetch(`${baseUrl}/internal/consultations/initialize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-secret': INTERNAL_SECRET,
      },
      body: JSON.stringify({
        appointmentId: APPT_2,
        patientId: PAT_1,
        doctorId: DOC_1,
        hospitalId: HOSP_1,
        appointmentSnapshot: {
          appointmentStartAt: new Date(Date.now() - 60000).toISOString(),
        },
      }),
    });
    const initData = await initRes.json();
    const cons2Id = initData.data._id;

    appointmentCompletionFailMode = true;
    const compFail = await fetch(`${baseUrl}/api/consultations/${cons2Id}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${doc1Token}`,
      },
      body: JSON.stringify({
        symptoms: 'Seasonal fever',
        noMedicationPrescribed: true,
      }),
    });
    const failData = await compFail.json();
    assert.equal(compFail.status, 200);
    assert.equal(failData.pendingSync, true);
    assert.equal(failData.data.status, 'FINALIZING');

    // Appointment Service recovers -> outboxWorker completes & publishes
    appointmentCompletionFailMode = false;
    await OutboxEvent.updateMany({ consultationId: cons2Id }, { $set: { nextRetryAt: null } });
    reviewNotificationFailure = true;
    const outboxSummary = await runOutboxPass();
    assert.ok(outboxSummary.processed >= 1);
    const reviewEventFilter = { consultationId: cons2Id, eventType: 'SEND_REVIEW_REQUEST' };
    // The independent review event may run before the appointment-sync event.
    await OutboxEvent.updateOne(reviewEventFilter, { $set: { nextRetryAt: null } });
    await runOutboxPass();
    const pending = await OutboxEvent.findOne(reviewEventFilter);
    assert.equal(pending.status, 'PENDING');
    assert.ok(reviewNotificationKeys.has('review_request_' + APPT_2));
    reviewNotificationFailure = false;
    await OutboxEvent.updateOne(reviewEventFilter, { $set: { nextRetryAt: null } });
    await runOutboxPass();
    const sent = await OutboxEvent.findOne(reviewEventFilter);
    assert.equal(sent.status, 'PROCESSED');
    assert.equal(await OutboxEvent.countDocuments(reviewEventFilter), 1);
    assert.deepEqual([...reviewNotificationKeys].sort(), ['review_request_' + APPT_1, 'review_request_' + APPT_2].sort());

    const recovered = await Consultation.findById(cons2Id);
    assert.equal(recovered.status, 'COMPLETED');
    assert.ok(recovered.publishedAt);
  });
});
