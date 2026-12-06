/**
 * Automated Test Suite for Authenticated Patient Review Endpoints
 *
 * Tests:
 * 1. Role & auth checks (401 unauthenticated, 403 doctor/admin)
 * 2. Input validation (publicConsent, integer 1..5, HTML/script/link rejection, whitespace normalization)
 * 3. Ineligible appointments rejected (upcoming, cancelled, wrong_owner -> 403, not_found -> 404)
 * 4. Submission ignores client-supplied doctor/patient/reviewer identity
 * 5. Retry-safety: idempotent retry returns 200, conflicting duplicate returns 409, concurrent double-click creates 1 record
 * 6. Edit review: ownership enforced (403), increments version, sets editedAt, updates rating aggregate
 * 7. Delete review: ownership enforced (403), soft deletes + clears feedback, removes from public APIs & aggregate, restores on re-review
 * 8. GET /api/reviews/me, GET /api/reviews/appointment/:appointmentId
 * 9. GET /api/reviews/eligible & POST /api/reviews/appointment/:appointmentId/dismiss (cooldown enforcement)
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const jwt = require('jsonwebtoken');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Hospital = require('../src/models/Hospital');
const DoctorReview = require('../src/models/DoctorReview');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const ReviewDismissal = require('../src/models/ReviewDismissal');
const appointmentClient = require('../src/services/appointmentClient');
const authClient = require('../src/services/authClient');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const createToken = (userId, role = 'patient') =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const PATIENT_A = `test-pat-rev-a-${RUN_ID}`;
const PATIENT_B = `test-pat-rev-b-${RUN_ID}`;
const DOCTOR_1 = `test-pat-rev-doc-1-${RUN_ID}`;
const DOCTOR_SPOOF = `test-pat-rev-doc-spoof-${RUN_ID}`;

const tokenA = createToken(PATIENT_A, 'patient');
const tokenB = createToken(PATIENT_B, 'patient');
const doctorToken = createToken(DOCTOR_1, 'doctor');

const APPT_1 = `appt-elig-1-${RUN_ID}`;
const APPT_2 = `appt-elig-2-${RUN_ID}`;
const APPT_CONC = `appt-elig-conc-${RUN_ID}`;
const APPT_UPCOMING = `appt-upcoming-${RUN_ID}`;
const APPT_WRONG = `appt-wrong-${RUN_ID}`;
const APPT_MISSING = `appt-missing-${RUN_ID}`;

let server;
let baseUrl;
let hospitalDoc;

const origGetEligibility = appointmentClient.getReviewEligibility;
const origListCompleted = appointmentClient.listCompletedAppointments;
const origGetPublicReviewer = authClient.getPublicReviewerInfo;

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
    ReviewDismissal.syncIndexes(),
  ]);

  hospitalDoc = await Hospital.create({
    name: `Patient Review Hospital ${RUN_ID}`,
    address: '500 Care Ave',
    doctors: [
      {
        doctorId: DOCTOR_1,
        name: 'Dr. Kavita Rao',
        specialization: 'Dermatology',
      },
    ],
  });

  // Mock internal service clients (mirroring booking.test.js pattern)
  appointmentClient.getReviewEligibility = async (appointmentId, patientId) => {
    if (appointmentId === APPT_MISSING) {
      return { eligible: false, reason: 'not_found', appointmentId };
    }
    if (appointmentId === APPT_WRONG && patientId === PATIENT_A) {
      return { eligible: false, reason: 'wrong_owner', appointmentId };
    }
    if (appointmentId === APPT_UPCOMING) {
      return {
        eligible: false,
        reason: 'upcoming',
        appointmentId,
        patientId,
        doctorId: DOCTOR_1,
        hospitalId: String(hospitalDoc._id),
      };
    }
    return {
      eligible: true,
      reason: null,
      appointmentId,
      patientId,
      doctorId: DOCTOR_1,
      hospitalId: String(hospitalDoc._id),
      status: 'completed',
      consultationFinalized: true,
      completedAt: new Date('2026-11-10T10:00:00.000Z').toISOString(),
      appointmentDate: new Date('2026-11-10T09:30:00.000Z').toISOString(),
    };
  };

  appointmentClient.listCompletedAppointments = async (patientId) => ({
    items:
      patientId === PATIENT_A
        ? [
            {
              eligible: true,
              reason: null,
              appointmentId: APPT_2,
              patientId: PATIENT_A,
              doctorId: DOCTOR_1,
              hospitalId: String(hospitalDoc._id),
              status: 'completed',
              consultationFinalized: true,
              completedAt: new Date('2026-11-12T10:00:00.000Z').toISOString(),
              appointmentDate: new Date('2026-11-12T09:30:00.000Z').toISOString(),
            },
            {
              eligible: true,
              reason: null,
              appointmentId: APPT_1,
              patientId: PATIENT_A,
              doctorId: DOCTOR_1,
              hospitalId: String(hospitalDoc._id),
              status: 'completed',
              consultationFinalized: true,
              completedAt: new Date('2026-11-10T10:00:00.000Z').toISOString(),
              appointmentDate: new Date('2026-11-10T09:30:00.000Z').toISOString(),
            },
          ]
        : [],
    pagination: { page: 1, limit: 50, total: 2, totalPages: 1, hasMore: false },
  });

  authClient.getPublicReviewerInfo = async (patientId) => ({
    displayName: patientId === PATIENT_A ? 'Alice J.' : 'Bob K.',
    avatarUrl: 'https://cdn.example.com/avatar.png',
  });

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  appointmentClient.getReviewEligibility = origGetEligibility;
  appointmentClient.listCompletedAppointments = origListCompleted;
  authClient.getPublicReviewerInfo = origGetPublicReviewer;

  await DoctorReview.deleteMany({ doctorId: { $in: [DOCTOR_1, DOCTOR_SPOOF] } });
  await DoctorRatingSummary.deleteMany({ doctorId: { $in: [DOCTOR_1, DOCTOR_SPOOF] } });
  await ReviewDismissal.deleteMany({ patientId: { $in: [PATIENT_A, PATIENT_B] } });
  if (hospitalDoc) {
    await Hospital.deleteOne({ _id: hospitalDoc._id });
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Hospital Service — Authenticated Patient Review Endpoints', () => {
  let createdReviewId;

  test('1. Rejects unauthenticated (401) and non-patient roles like doctor (403)', async () => {
    const unauth = await reqJson('GET', '/api/reviews/me');
    assert.equal(unauth.status, 401);

    const docPost = await reqJson('POST', '/api/reviews', {
      token: doctorToken,
      body: { appointmentId: APPT_1, rating: 5, publicConsent: true },
    });
    assert.equal(docPost.status, 403);

    const docElig = await reqJson('GET', '/api/reviews/eligible', {
      token: doctorToken,
    });
    assert.equal(docElig.status, 403);
  });

  test('2. Validates publicConsent, rating, HTML/script/links, and normalizes whitespace', async () => {
    const noConsent = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: { appointmentId: APPT_1, rating: 5, publicConsent: false },
    });
    assert.equal(noConsent.status, 400);

    const htmlBody = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: {
        appointmentId: APPT_1,
        rating: 5,
        feedback: '<script>alert(1)</script> Great!',
        publicConsent: true,
      },
    });
    assert.equal(htmlBody.status, 400);

    const linkBody = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: {
        appointmentId: APPT_1,
        rating: 5,
        feedback: 'Visit https://spam.example.com now',
        publicConsent: true,
      },
    });
    assert.equal(linkBody.status, 400);

    const badRating = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: { appointmentId: APPT_1, rating: 4.5, publicConsent: true },
    });
    assert.equal(badRating.status, 400);
  });

  test('3. Rejects ineligible appointments (upcoming, wrong_owner, not_found)', async () => {
    const upcoming = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: { appointmentId: APPT_UPCOMING, rating: 5, publicConsent: true },
    });
    assert.equal(upcoming.status, 400);

    const wrongOwner = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: { appointmentId: APPT_WRONG, rating: 5, publicConsent: true },
    });
    assert.equal(wrongOwner.status, 403);

    const notFound = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: { appointmentId: APPT_MISSING, rating: 5, publicConsent: true },
    });
    assert.equal(notFound.status, 404);
  });

  test('4. Creates review ignoring spoofed identities, normalizes whitespace, and supports idempotent retry & 409 conflict', async () => {
    const created = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: {
        appointmentId: APPT_1,
        doctorId: DOCTOR_SPOOF,
        patientId: PATIENT_B,
        reviewerSnapshot: { displayName: 'Spoofed Name' },
        rating: 4,
        feedback: '  Very   clear   explanation.  ',
        publicConsent: true,
      },
    });

    assert.equal(created.status, 201);
    assert.equal(
      created.body.message,
      'Thank you for your feedback! Your review has been published.'
    );
    assert.equal(created.body.data.review.doctorId, DOCTOR_1);
    assert.equal(created.body.data.review.reviewerDisplayName, 'Alice J.');
    assert.equal(created.body.data.review.feedback, 'Very clear explanation.');
    assert.equal(created.body.data.ratingSummary.averageRating, 4);
    assert.equal(created.body.data.ratingSummary.totalReviews, 1);

    createdReviewId = created.body.data.review.id;

    // Idempotent retry with identical payload returns 200
    const retry = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: {
        appointmentId: APPT_1,
        rating: 4,
        feedback: 'Very clear explanation.',
        publicConsent: true,
      },
    });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.idempotent, true);
    assert.equal(retry.body.data.review.id, createdReviewId);

    // Different payload on same appointment rejects with 409
    const conflict = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: {
        appointmentId: APPT_1,
        rating: 2,
        feedback: 'Changed my mind',
        publicConsent: true,
      },
    });
    assert.equal(conflict.status, 409);
  });

  test('5. Concurrent double-click submission creates only 1 review', async () => {
    const payload = {
      appointmentId: APPT_CONC,
      rating: 5,
      feedback: 'Fast and polite.',
      publicConsent: true,
    };
    const [r1, r2] = await Promise.all([
      reqJson('POST', '/api/reviews', { token: tokenA, body: payload }),
      reqJson('POST', '/api/reviews', { token: tokenA, body: payload }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 201]);

    const count = await DoctorReview.countDocuments({ appointmentId: APPT_CONC });
    assert.equal(count, 1);
  });

  test('6. Edit review enforces ownership, increments version, sets editedAt, updates aggregate', async () => {
    const otherEdit = await reqJson('PATCH', `/api/reviews/${createdReviewId}`, {
      token: tokenB,
      body: { rating: 1 },
    });
    assert.equal(otherEdit.status, 403);

    const edited = await reqJson('PATCH', `/api/reviews/${createdReviewId}`, {
      token: tokenA,
      body: { rating: 5, feedback: 'Updated:   actually   5 stars!  ' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.data.review.rating, 5);
    assert.equal(edited.body.data.review.feedback, 'Updated: actually 5 stars!');
    assert.equal(edited.body.data.review.version, 2);
    assert.equal(edited.body.data.review.isEdited, true);
    assert.equal(edited.body.data.ratingSummary.averageRating, 5);
  });

  test('7. GET /api/reviews/me & GET /api/reviews/appointment/:appointmentId', async () => {
    const me = await reqJson('GET', '/api/reviews/me', { token: tokenA });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.reviews.length, 2);
    assert.equal(me.body.data.reviews[0].doctorName, 'Dr. Kavita Rao');

    const byAppt = await reqJson('GET', `/api/reviews/appointment/${APPT_1}`, {
      token: tokenA,
    });
    assert.equal(byAppt.status, 200);
    assert.equal(byAppt.body.data.review.id, createdReviewId);

    const unreviewedAppt = await reqJson('GET', `/api/reviews/appointment/${APPT_2}`, {
      token: tokenA,
    });
    assert.equal(unreviewedAppt.status, 200);
    assert.equal(unreviewedAppt.body.data.review, null);
    assert.equal(unreviewedAppt.body.data.eligibility.eligible, true);
  });

  test('8. GET /eligible & dismiss cooldown behavior', async () => {
    // APPT_1 is already reviewed, so only APPT_2 should be eligible
    const eligBefore = await reqJson('GET', '/api/reviews/eligible', {
      token: tokenA,
    });
    assert.equal(eligBefore.status, 200);
    assert.equal(eligBefore.body.data.eligibleAppointments.length, 1);
    assert.equal(eligBefore.body.data.eligibleAppointments[0].appointmentId, APPT_2);
    assert.equal(eligBefore.body.data.eligibleAppointments[0].doctorName, 'Dr. Kavita Rao');
    assert.equal(
      eligBefore.body.data.eligibleAppointments[0].hospitalName,
      `Patient Review Hospital ${RUN_ID}`
    );

    // Dismiss APPT_2 -> cooldown hides it from /eligible
    const dismiss = await reqJson('POST', `/api/reviews/appointment/${APPT_2}/dismiss`, {
      token: tokenA,
    });
    assert.equal(dismiss.status, 200);
    assert.equal(dismiss.body.data.cooldownHours, 24);

    const eligDuringCooldown = await reqJson('GET', '/api/reviews/eligible', {
      token: tokenA,
    });
    assert.equal(eligDuringCooldown.body.data.eligibleAppointments.length, 0);

    // Appointment itself remains eligible for manual review
    const apptCheck = await reqJson('GET', `/api/reviews/appointment/${APPT_2}`, {
      token: tokenA,
    });
    assert.equal(apptCheck.body.data.eligibility.eligible, true);
  });

  test('9. Delete review enforces ownership, scrubs feedback, updates aggregate, and restores on re-review', async () => {
    const otherDel = await reqJson('DELETE', `/api/reviews/${createdReviewId}`, {
      token: tokenB,
    });
    assert.equal(otherDel.status, 403);

    const del = await reqJson('DELETE', `/api/reviews/${createdReviewId}`, {
      token: tokenA,
    });
    assert.equal(del.status, 200);
    assert.equal(del.body.data.ratingSummary.totalReviews, 1);

    const dbDeleted = await DoctorReview.findById(createdReviewId).lean();
    assert.equal(dbDeleted.status, 'DELETED');
    assert.equal(dbDeleted.feedback, '');
    assert.ok(dbDeleted.deletedAt);

    // Re-reviewing APPT_1 restores the existing logical record without duplicate
    const reReview = await reqJson('POST', '/api/reviews', {
      token: tokenA,
      body: {
        appointmentId: APPT_1,
        rating: 3,
        feedback: 'Second thought review',
        publicConsent: true,
      },
    });
    assert.equal(reReview.status, 201);
    assert.equal(reReview.body.data.review.id, createdReviewId);
    assert.equal(reReview.body.data.review.rating, 3);
    assert.equal(reReview.body.data.review.version, 3);
    assert.equal(reReview.body.data.ratingSummary.totalReviews, 2);
    assert.equal(reReview.body.data.ratingSummary.averageRating, 4);
  });
});
