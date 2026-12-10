/**
 * Automated Test Suite for Public Unauthenticated Doctor Reviews & Rating Summary Endpoints
 *
 * Tests:
 * 1. Unauthenticated access to GET /api/doctors/:doctorId/reviews & /rating-summary & /:doctorId
 * 2. Server-side pagination & max limit cap (50)
 * 3. Star rating filter (rating=1..5) & sorting (recent | highest | lowest)
 * 4. Empty results & unrated doctor summary (averageRating: null, hasReviews: false)
 * 5. Invalid query params rejected with 400
 * 6. DELETED and HIDDEN reviews excluded from public results
 * 7. Strict allow-list serialization (zero private field leakage)
 * 8. Rate limiter unit check (429 when max exceeded)
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('../src/app');
const Hospital = require('../src/models/Hospital');
const DoctorReview = require('../src/models/DoctorReview');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const { createRateLimiter } = require('../src/middleware/rateLimiter');
const {
  createOrRestoreReview,
  hideReviewWithAggregate,
  softDeleteReviewWithAggregate,
  editReviewWithAggregate,
} = require('../src/services/ratingAggregateService');

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const DOC_PUBLIC = `test-pub-doc-${RUN_ID}`;
const DOC_UNRATED = `test-pub-doc-unrated-${RUN_ID}`;
const PATIENT_SECRET_ID = `secret-patient-id-${RUN_ID}`;

let server;
let baseUrl;
let hospitalDoc;

async function getJson(urlPath) {
  const res = await fetch(`${baseUrl}${urlPath}`);
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  await Promise.all([
    DoctorReview.syncIndexes(),
    DoctorRatingSummary.syncIndexes(),
  ]);

  hospitalDoc = await Hospital.create({
    name: `Public Review Hospital ${RUN_ID}`,
    address: '100 Health Way',
    adminId: `secret-admin-id-${RUN_ID}`,
    defaultFee: 300,
    doctors: [
      {
        doctorId: DOC_PUBLIC,
        name: 'Dr. Priya Nair',
        specialization: 'Cardiology',
        consultationFee: 500,
      },
      {
        doctorId: DOC_UNRATED,
        name: 'Dr. Fresh',
        specialization: 'General Medicine',
      },
    ],
  });

  // Seed 4 published reviews (ratings 5, 4, 2, 5 -> sum 16, avg 4.0)
  // plus 1 HIDDEN and 1 DELETED review
  const r1 = await createOrRestoreReview({
    appointmentId: `pub-appt-1-${RUN_ID}`,
    doctorId: DOC_PUBLIC,
    patientId: PATIENT_SECRET_ID,
    hospitalId: String(hospitalDoc._id),
    rating: 5,
    feedback: 'Very attentive and clear.',
    reviewerSnapshot: { displayName: 'Rohan K.', avatarUrl: 'https://example.com/a.png' },
  });
  await DoctorReview.updateOne(
    { _id: r1.review._id },
    { $set: { publishedAt: new Date('2026-11-01T10:00:00.000Z') } }
  );

  const r2 = await createOrRestoreReview({
    appointmentId: `pub-appt-2-${RUN_ID}`,
    doctorId: DOC_PUBLIC,
    patientId: PATIENT_SECRET_ID,
    hospitalId: String(hospitalDoc._id),
    rating: 4,
    feedback: 'Good consultation.',
    reviewerSnapshot: { displayName: 'Meera S.', avatarUrl: '' },
  });
  await DoctorReview.updateOne(
    { _id: r2.review._id },
    { $set: { publishedAt: new Date('2026-11-02T10:00:00.000Z') } }
  );

  const r3 = await createOrRestoreReview({
    appointmentId: `pub-appt-3-${RUN_ID}`,
    doctorId: DOC_PUBLIC,
    patientId: PATIENT_SECRET_ID,
    hospitalId: String(hospitalDoc._id),
    rating: 2,
    feedback: 'Long wait time.',
    reviewerSnapshot: { displayName: 'Karan M.', avatarUrl: '' },
  });
  await DoctorReview.updateOne(
    { _id: r3.review._id },
    { $set: { publishedAt: new Date('2026-11-03T10:00:00.000Z') } }
  );

  const r4 = await createOrRestoreReview({
    appointmentId: `pub-appt-4-${RUN_ID}`,
    doctorId: DOC_PUBLIC,
    patientId: PATIENT_SECRET_ID,
    hospitalId: String(hospitalDoc._id),
    rating: 4,
    feedback: 'Edited to 5 stars.',
    reviewerSnapshot: { displayName: 'Anita D.', avatarUrl: '' },
  });
  await editReviewWithAggregate({ reviewId: r4.review._id, rating: 5 });
  await DoctorReview.updateOne(
    { _id: r4.review._id },
    { $set: { publishedAt: new Date('2026-11-04T10:00:00.000Z') } }
  );

  const rHidden = await createOrRestoreReview({
    appointmentId: `pub-appt-hidden-${RUN_ID}`,
    doctorId: DOC_PUBLIC,
    patientId: PATIENT_SECRET_ID,
    hospitalId: String(hospitalDoc._id),
    rating: 1,
    feedback: 'Hidden spam review',
    reviewerSnapshot: { displayName: 'Spammer', avatarUrl: '' },
  });
  await hideReviewWithAggregate(rHidden.review._id, {
    hiddenBy: 'mod-1',
    hiddenReason: 'Spam',
  });

  const rDeleted = await createOrRestoreReview({
    appointmentId: `pub-appt-deleted-${RUN_ID}`,
    doctorId: DOC_PUBLIC,
    patientId: PATIENT_SECRET_ID,
    hospitalId: String(hospitalDoc._id),
    rating: 1,
    feedback: 'Deleted review',
    reviewerSnapshot: { displayName: 'Ghost', avatarUrl: '' },
  });
  await softDeleteReviewWithAggregate(rDeleted.review._id);

  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await DoctorReview.deleteMany({ doctorId: { $in: [DOC_PUBLIC, DOC_UNRATED] } });
  await DoctorRatingSummary.deleteMany({ doctorId: { $in: [DOC_PUBLIC, DOC_UNRATED] } });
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

describe('Hospital Service — Public Reviews & Rating Summary Endpoints', () => {
  test('1. Unauthenticated rating-summary returns rounded average, distribution with percentages, and hasReviews=true', async () => {
    const { status, body } = await getJson(`/api/doctors/${DOC_PUBLIC}/rating-summary`);
    assert.equal(status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.averageRating, 4);
    assert.equal(body.data.totalReviews, 4);
    assert.equal(body.data.hasReviews, true);
    assert.deepEqual(body.data.ratingDistribution[5], { count: 2, percentage: 50 });
    assert.deepEqual(body.data.ratingDistribution[4], { count: 1, percentage: 25 });
    assert.deepEqual(body.data.ratingDistribution[2], { count: 1, percentage: 25 });
    assert.deepEqual(body.data.ratingDistribution[1], { count: 0, percentage: 0 });
  });

  test('2. Unrated doctor returns averageRating: null, totalReviews: 0, hasReviews: false', async () => {
    const { status, body } = await getJson(`/api/doctors/${DOC_UNRATED}/rating-summary`);
    assert.equal(status, 200);
    assert.equal(body.data.averageRating, null);
    assert.equal(body.data.totalReviews, 0);
    assert.equal(body.data.hasReviews, false);

    const revRes = await getJson(`/api/doctors/${DOC_UNRATED}/reviews`);
    assert.equal(revRes.status, 200);
    assert.deepEqual(revRes.body.data.reviews, []);
    assert.equal(revRes.body.data.pagination.total, 0);
    assert.equal(revRes.body.data.pagination.hasMore, false);
  });

  test('3. Pagination, max limit cap (50), and HIDDEN/DELETED exclusion', async () => {
    const p1 = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?page=1&limit=2`);
    assert.equal(p1.status, 200);
    assert.equal(p1.body.data.reviews.length, 2);
    assert.equal(p1.body.data.pagination.total, 4);
    assert.equal(p1.body.data.pagination.totalPages, 2);
    assert.equal(p1.body.data.pagination.hasMore, true);
    // Default sort is recent -> Nov 4 (Anita) then Nov 3 (Karan)
    assert.equal(p1.body.data.reviews[0].reviewerDisplayName, 'Anita D.');
    assert.equal(p1.body.data.reviews[0].isEdited, true);
    assert.equal(p1.body.data.reviews[1].reviewerDisplayName, 'Karan M.');

    const p2 = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?page=2&limit=2`);
    assert.equal(p2.status, 200);
    assert.equal(p2.body.data.reviews.length, 2);
    assert.equal(p2.body.data.pagination.hasMore, false);

    // Limit capped at 50
    const capped = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?limit=500`);
    assert.equal(capped.status, 200);
    assert.equal(capped.body.data.pagination.limit, 50);
  });

  test('4. Filtering by rating and sorting (highest / lowest / recent)', async () => {
    const fiveStars = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?rating=5`);
    assert.equal(fiveStars.status, 200);
    assert.equal(fiveStars.body.data.reviews.length, 2);
    assert.ok(fiveStars.body.data.reviews.every((r) => r.rating === 5));

    const emptyFilter = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?rating=3`);
    assert.equal(emptyFilter.status, 200);
    assert.deepEqual(emptyFilter.body.data.reviews, []);
    assert.equal(emptyFilter.body.data.pagination.total, 0);

    const highest = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?sort=highest`);
    assert.equal(highest.status, 200);
    assert.deepEqual(
      highest.body.data.reviews.map((r) => r.rating),
      [5, 5, 4, 2]
    );

    const lowest = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews?sort=lowest`);
    assert.equal(lowest.status, 200);
    assert.deepEqual(
      lowest.body.data.reviews.map((r) => r.rating),
      [2, 4, 5, 5]
    );
  });

  test('5. Invalid query parameters are rejected with 400', async () => {
    const badUrls = [
      `/api/doctors/${DOC_PUBLIC}/reviews?page=0`,
      `/api/doctors/${DOC_PUBLIC}/reviews?page=abc`,
      `/api/doctors/${DOC_PUBLIC}/reviews?limit=-1`,
      `/api/doctors/${DOC_PUBLIC}/reviews?rating=0`,
      `/api/doctors/${DOC_PUBLIC}/reviews?rating=6`,
      `/api/doctors/${DOC_PUBLIC}/reviews?sort=random`,
    ];

    for (const url of badUrls) {
      const { status, body } = await getJson(url);
      assert.equal(status, 400, `Expected 400 for ${url}`);
      assert.equal(body.success, false);
    }
  });

  test('6. Strict allow-list serializer leaks zero private fields', async () => {
    const { body } = await getJson(`/api/doctors/${DOC_PUBLIC}/reviews`);
    const review = body.data.reviews[0];
    const allowedKeys = [
      'id',
      'rating',
      'feedback',
      'reviewerDisplayName',
      'reviewerAvatarUrl',
      'isVerifiedAppointment',
      'publishedAt',
      'editedAt',
      'isEdited',
    ].sort();

    assert.deepEqual(Object.keys(review).sort(), allowedKeys);
    assert.equal(review.patientId, undefined);
    assert.equal(review.appointmentId, undefined);
    assert.equal(review.hospitalId, undefined);
    assert.equal(review.hiddenBy, undefined);
    assert.equal(review.status, undefined);

    const serializedStr = JSON.stringify(body);
    assert.equal(serializedStr.includes(PATIENT_SECRET_ID), false);
    assert.equal(serializedStr.includes(`pub-appt-`), false);

    // Public doctor profile also omits adminId
    const prof = await getJson(`/api/doctors/${DOC_PUBLIC}`);
    assert.equal(prof.status, 200);
    assert.equal(prof.body.data.name, 'Dr. Priya Nair');
    assert.equal(prof.body.data.consultationFee, 500);
    assert.equal(prof.body.data.ratingSummary.averageRating, 4);
    assert.equal(JSON.stringify(prof.body).includes(`secret-admin-id-${RUN_ID}`), false);
  });

  test('7. Rate limiter returns 429 when max requests exceeded', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      const limiter = createRateLimiter({ windowMs: 60000, max: 2 });
      const req = { ip: '127.0.0.1', headers: {} };
      let statusSent = 200;
      const res = {
        set: () => {},
        status: (code) => {
          statusSent = code;
          return { json: () => {} };
        },
      };
      let nextCount = 0;
      const next = () => {
        nextCount += 1;
      };

      limiter(req, res, next);
      limiter(req, res, next);
      limiter(req, res, next);

      assert.equal(nextCount, 2);
      assert.equal(statusSent, 429);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
