/**
 * Automated Test Suite for Review Reporting & Admin Moderation
 *
 * Tests:
 * 1. Reporting: requires auth, validates reason enum, enforces 1 report per user per review (409)
 * 2. Permissions: patients and doctors cannot access admin moderation endpoints (403); doctors have no edit/hide/delete endpoints
 * 3. Negativity alone cannot be a hiding reason (400 if not in MODERATION_REASONS)
 * 4. Admin hide removes review from public APIs and rating aggregate, resolves open reports, and appends audit log
 * 5. Admin restore adds review back to public APIs and rating aggregate and appends audit log
 * 6. Admin dismiss report marks report DISMISSED without hiding review and appends audit log
 * 7. ReviewModerationLog is append-only (updates/deletes throw)
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const DoctorReview = require('../src/models/DoctorReview');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const ReviewReport = require('../src/models/ReviewReport');
const ReviewModerationLog = require('../src/models/ReviewModerationLog');
const { createOrRestoreReview } = require('../src/services/ratingAggregateService');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const createToken = (userId, role) =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const DOCTOR_1 = `test-mod-doc-${RUN_ID}`;
const HOSPITAL_1 = `test-mod-hosp-${RUN_ID}`;
const PATIENT_1 = `test-mod-pat-1-${RUN_ID}`;
const PATIENT_2 = `test-mod-pat-2-${RUN_ID}`;
const ADMIN_1 = `test-mod-admin-${RUN_ID}`;

const patient1Token = createToken(PATIENT_1, 'patient');
const patient2Token = createToken(PATIENT_2, 'patient');
const doctorToken = createToken(DOCTOR_1, 'doctor');
const adminToken = createToken(ADMIN_1, 'admin');

let server;
let baseUrl;
let review1Id;
let review2Id;

async function reqJson(method, urlPath, { token = null, body = undefined } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, body: data };
}

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  await Promise.all([
    DoctorReview.syncIndexes(),
    DoctorRatingSummary.syncIndexes(),
    ReviewReport.syncIndexes(),
  ]);

  const r1 = await createOrRestoreReview({
    appointmentId: `mod-appt-1-${RUN_ID}`,
    doctorId: DOCTOR_1,
    patientId: PATIENT_1,
    hospitalId: HOSPITAL_1,
    rating: 2,
    feedback: 'Doctor was running late, not great experience.',
    reviewerSnapshot: { displayName: 'Alice P.', avatarUrl: '' },
  });
  review1Id = String(r1.review._id);

  const r2 = await createOrRestoreReview({
    appointmentId: `mod-appt-2-${RUN_ID}`,
    doctorId: DOCTOR_1,
    patientId: PATIENT_2,
    hospitalId: HOSPITAL_1,
    rating: 4,
    feedback: 'Very helpful consultation.',
    reviewerSnapshot: { displayName: 'Bob K.', avatarUrl: '' },
  });
  review2Id = String(r2.review._id);

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  const reviewIds = [review1Id, review2Id].map((id) => new mongoose.Types.ObjectId(id));
  await ReviewModerationLog.collection.deleteMany({ reviewId: { $in: reviewIds } });
  await ReviewReport.deleteMany({ reviewId: { $in: reviewIds } });
  await DoctorReview.deleteMany({ doctorId: DOCTOR_1 });
  await DoctorRatingSummary.deleteMany({ doctorId: DOCTOR_1 });
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Hospital Service — Review Reporting & Admin Moderation', () => {
  let report1Id;
  let report2Id;

  test('1. Reporting requires auth, validates reason enum, and enforces 1 report per user per review', async () => {
    const unauth = await reqJson('POST', `/api/reviews/${review1Id}/report`, {
      body: { reason: 'spam' },
    });
    assert.equal(unauth.status, 401);

    const badReason = await reqJson('POST', `/api/reviews/${review1Id}/report`, {
      token: patient2Token,
      body: { reason: 'negative-rating' },
    });
    assert.equal(badReason.status, 400);

    const rep1 = await reqJson('POST', `/api/reviews/${review1Id}/report`, {
      token: patient2Token,
      body: { reason: 'spam', note: 'Looks suspicious' },
    });
    assert.equal(rep1.status, 201);
    report1Id = rep1.body.data.id;

    // Duplicate report by same user rejected with 409
    const dup = await reqJson('POST', `/api/reviews/${review1Id}/report`, {
      token: patient2Token,
      body: { reason: 'harassment' },
    });
    assert.equal(dup.status, 409);

    // Doctor can also report a review, creating a separate report
    const rep2 = await reqJson('POST', `/api/reviews/${review2Id}/report`, {
      token: doctorToken,
      body: { reason: 'personal-info', note: 'Contains phone' },
    });
    assert.equal(rep2.status, 201);
    report2Id = rep2.body.data.id;
  });

  test('2. Doctors and patients cannot access admin moderation or edit/delete/hide reviews', async () => {
    const patReports = await reqJson('GET', '/api/reviews/admin/reports', {
      token: patient1Token,
    });
    assert.equal(patReports.status, 403);

    const docReports = await reqJson('GET', '/api/reviews/admin/reports', {
      token: doctorToken,
    });
    assert.equal(docReports.status, 403);

    const docHide = await reqJson('POST', `/api/reviews/admin/${review1Id}/hide`, {
      token: doctorToken,
      body: { reason: 'spam' },
    });
    assert.equal(docHide.status, 403);

    const docEdit = await reqJson('PATCH', `/api/reviews/${review1Id}`, {
      token: doctorToken,
      body: { rating: 5 },
    });
    assert.equal(docEdit.status, 403);

    const docDel = await reqJson('DELETE', `/api/reviews/${review1Id}`, {
      token: doctorToken,
    });
    assert.equal(docDel.status, 403);
  });

  test('3. Admin cannot hide solely for negativity and can list reports', async () => {
    const reports = await reqJson('GET', '/api/reviews/admin/reports?status=OPEN', {
      token: adminToken,
    });
    assert.equal(reports.status, 200);
    assert.ok(reports.body.data.reports.length >= 2);

    const negHide = await reqJson('POST', `/api/reviews/admin/${review1Id}/hide`, {
      token: adminToken,
      body: { reason: 'too-negative' },
    });
    assert.equal(negHide.status, 400);
  });

  test('4. Admin hide removes review from public APIs & aggregate and creates audit log', async () => {
    // Before hiding: 2 reviews (2 + 4 = 6, avg = 3.0)
    const beforePub = await reqJson('GET', `/api/doctors/${DOCTOR_1}/rating-summary`);
    assert.equal(beforePub.body.data.totalReviews, 2);
    assert.equal(beforePub.body.data.averageRating, 3);

    const hidden = await reqJson('POST', `/api/reviews/admin/${review1Id}/hide`, {
      token: adminToken,
      body: { reason: 'spam' },
    });
    assert.equal(hidden.status, 200);
    assert.equal(hidden.body.data.status, 'HIDDEN');
    assert.equal(hidden.body.data.ratingSummary.totalReviews, 1);
    assert.equal(hidden.body.data.ratingSummary.averageRating, 4);

    // Public reviews endpoint excludes hidden review
    const pubReviews = await reqJson('GET', `/api/doctors/${DOCTOR_1}/reviews`);
    assert.equal(pubReviews.body.data.reviews.length, 1);
    assert.equal(pubReviews.body.data.reviews[0].id, review2Id);

    // Report1 resolved automatically
    const rep1Doc = await ReviewReport.findById(report1Id).lean();
    assert.equal(rep1Doc.status, 'RESOLVED');

    // Audit log recorded
    const logs = await ReviewModerationLog.find({ reviewId: review1Id }).lean();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].action, 'HIDE_REVIEW');
    assert.equal(logs[0].actorId, ADMIN_1);
    assert.equal(logs[0].reason, 'spam');
    assert.equal(logs[0].previousStatus, 'PUBLISHED');
    assert.equal(logs[0].nextStatus, 'HIDDEN');
  });

  test('5. Admin restore adds review back to public APIs & aggregate and appends audit log', async () => {
    const restored = await reqJson('POST', `/api/reviews/admin/${review1Id}/restore`, {
      token: adminToken,
      body: { reason: 'False positive' },
    });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.data.status, 'PUBLISHED');
    assert.equal(restored.body.data.ratingSummary.totalReviews, 2);
    assert.equal(restored.body.data.ratingSummary.averageRating, 3);

    const logs = await ReviewModerationLog.find({ reviewId: review1Id })
      .sort({ timestamp: 1 })
      .lean();
    assert.equal(logs.length, 2);
    assert.equal(logs[1].action, 'RESTORE_REVIEW');
    assert.equal(logs[1].previousStatus, 'HIDDEN');
    assert.equal(logs[1].nextStatus, 'PUBLISHED');
  });

  test('6. Admin dismiss report marks DISMISSED without hiding review and appends audit log', async () => {
    const dismissed = await reqJson(
      'POST',
      `/api/reviews/admin/reports/${report2Id}/dismiss`,
      {
        token: adminToken,
        body: { reason: 'No personal info found' },
      }
    );
    assert.equal(dismissed.status, 200);
    assert.equal(dismissed.body.data.status, 'DISMISSED');

    const rev2 = await DoctorReview.findById(review2Id).lean();
    assert.equal(rev2.status, 'PUBLISHED');

    const logs = await ReviewModerationLog.find({
      reviewId: review2Id,
      action: 'DISMISS_REPORT',
    }).lean();
    assert.equal(logs.length, 1);
    assert.equal(logs[0].previousStatus, 'OPEN');
    assert.equal(logs[0].nextStatus, 'DISMISSED');
  });

  test('7. ReviewModerationLog is append-only (updates and deletes are blocked)', async () => {
    await assert.rejects(
      () => ReviewModerationLog.updateOne({ reviewId: review1Id }, { $set: { reason: 'tamper' } }),
      /append-only/i
    );
    await assert.rejects(
      () => ReviewModerationLog.deleteMany({ reviewId: review1Id }),
      /append-only/i
    );
  });
});
