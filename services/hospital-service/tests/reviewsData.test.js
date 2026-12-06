/**
 * Automated Test Suite for Hospital Service Reviews & Rating Aggregates Data Layer
 *
 * Tests:
 * 1. Aggregate math (5, 5, 4, 3, 5 -> sum 22, total 5, avg 4.4) & distribution
 * 2. Edit lifecycle (old rating removed, new added, editedAt & version updated)
 * 3. Soft-delete lifecycle (removes contribution, prevents negative counts, avg=null at 0)
 * 4. Delete + re-review restore semantics (restores/replaces existing record, no duplicates)
 * 5. Active duplicate appointmentId rejection (409)
 * 6. Hide & restore moderation lifecycle (metadata + aggregate updates)
 * 7. Concurrent writes safety (parallel review submissions keep exact sum/count/avg)
 * 8. Idempotent reconciliation (reconcileDoctorRating & reconcileAll) from PUBLISHED only
 * 9. Backfill default summaries for existing doctors (averageRating: null, never fabricated)
 * 10. ReviewDismissal uniqueness & configurable REVIEW_DISMISS_COOLDOWN_HOURS
 * 11. DoctorReview validation (integer 1..5, plain-text HTML stripping, max 1000 chars)
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const Hospital = require('../src/models/Hospital');
const DoctorReview = require('../src/models/DoctorReview');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const ReviewDismissal = require('../src/models/ReviewDismissal');
const { isDismissalActive, getDismissCooldownHours } = require('../src/models/ReviewDismissal');
const {
  applyDelete,
  createOrRestoreReview,
  editReviewWithAggregate,
  softDeleteReviewWithAggregate,
  hideReviewWithAggregate,
  restoreHiddenReviewWithAggregate,
  reconcileDoctorRating,
  reconcileAll,
  backfillDefaultSummaries,
} = require('../src/services/ratingAggregateService');

const RUN_ID = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const DOC_MAIN = `test-rev-doc-main-${RUN_ID}`;
const DOC_CONCURRENT = `test-rev-doc-conc-${RUN_ID}`;
const DOC_EMPTY = `test-rev-doc-empty-${RUN_ID}`;
const HOSP_1 = `test-rev-hosp-${RUN_ID}`;
const PATIENT_1 = `test-rev-pat-1-${RUN_ID}`;

const createdHospitalIds = [];
const doctorIdsToClean = [DOC_MAIN, DOC_CONCURRENT, DOC_EMPTY];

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
});

after(async () => {
  await DoctorReview.deleteMany({ doctorId: { $in: doctorIdsToClean } });
  await DoctorRatingSummary.deleteMany({ doctorId: { $in: doctorIdsToClean } });
  await ReviewDismissal.deleteMany({ patientId: PATIENT_1 });
  if (createdHospitalIds.length > 0) {
    await Hospital.deleteMany({ _id: { $in: createdHospitalIds } });
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
});

describe('Hospital Service — Reviews & Rating Aggregates Data Layer', () => {
  let review3Id;
  let review4Id;
  let deletedApptId;

  test('1. Aggregate math: 5, 5, 4, 3, 5 -> ratingSum 22, totalReviews 5, averageRating 4.4', async () => {
    const ratings = [5, 5, 4, 3, 5];
    const reviews = [];

    for (let i = 0; i < ratings.length; i += 1) {
      const { review } = await createOrRestoreReview({
        appointmentId: `appt-math-${RUN_ID}-${i}`,
        doctorId: DOC_MAIN,
        patientId: PATIENT_1,
        hospitalId: HOSP_1,
        rating: ratings[i],
        feedback: `Visit ${i + 1}`,
        reviewerSnapshot: { displayName: 'Alice P.', avatarUrl: '' },
      });
      reviews.push(review);
    }

    review4Id = reviews[2]._id; // rating 4
    review3Id = reviews[3]._id; // rating 3
    deletedApptId = reviews[2].appointmentId;

    const summary = await DoctorRatingSummary.findOne({ doctorId: DOC_MAIN }).lean();
    assert.equal(summary.ratingSum, 22);
    assert.equal(summary.totalReviews, 5);
    assert.ok(Math.abs(summary.averageRating - 4.4) < 1e-9);
    assert.deepEqual(summary.ratingDistribution, { 1: 0, 2: 0, 3: 1, 4: 1, 5: 3 });
  });

  test('2. Edit: changing 3 -> 5 updates sum to 24, avg to 4.8, sets editedAt and version 2', async () => {
    const { review, summary } = await editReviewWithAggregate({
      reviewId: review3Id,
      rating: 5,
      feedback: 'Updated feedback after follow-up',
    });

    assert.equal(review.rating, 5);
    assert.equal(review.version, 2);
    assert.ok(review.editedAt instanceof Date);
    assert.equal(summary.ratingSum, 24);
    assert.equal(summary.totalReviews, 5);
    assert.ok(Math.abs(summary.averageRating - 4.8) < 1e-9);
    assert.equal(summary.ratingDistribution[3], 0);
    assert.equal(summary.ratingDistribution[5], 4);
  });

  test('3. Soft-delete: removes contribution (rating 4) -> sum 20, total 4, avg 5', async () => {
    const { review, summary } = await softDeleteReviewWithAggregate(review4Id);

    assert.equal(review.status, 'DELETED');
    assert.ok(review.deletedAt instanceof Date);
    assert.equal(summary.ratingSum, 20);
    assert.equal(summary.totalReviews, 4);
    assert.equal(summary.averageRating, 5);
    assert.equal(summary.ratingDistribution[4], 0);
  });

  test('4. Delete & restore semantics: re-reviewing same deleted appointment restores record without duplicate', async () => {
    const { review, summary, restored } = await createOrRestoreReview({
      appointmentId: deletedApptId,
      doctorId: DOC_MAIN,
      patientId: PATIENT_1,
      hospitalId: HOSP_1,
      rating: 4,
      feedback: 'Re-submitted review',
      reviewerSnapshot: { displayName: 'Alice P.', avatarUrl: '' },
    });

    assert.equal(restored, true);
    assert.equal(String(review._id), String(review4Id));
    assert.equal(review.status, 'PUBLISHED');
    assert.equal(review.deletedAt, null);
    assert.equal(review.version, 2);
    assert.equal(summary.ratingSum, 24);
    assert.equal(summary.totalReviews, 5);

    const countForAppt = await DoctorReview.countDocuments({
      appointmentId: deletedApptId,
    });
    assert.equal(countForAppt, 1);

    // Active duplicate appointmentId must reject with 409
    await assert.rejects(
      () =>
        createOrRestoreReview({
          appointmentId: deletedApptId,
          doctorId: DOC_MAIN,
          patientId: PATIENT_1,
          hospitalId: HOSP_1,
          rating: 1,
          reviewerSnapshot: { displayName: 'Alice P.', avatarUrl: '' },
        }),
      (err) => err.statusCode === 409
    );
  });

  test('5. Hide & restore moderation lifecycle updates metadata and rating aggregate', async () => {
    const hidden = await hideReviewWithAggregate(review4Id, {
      hiddenBy: 'admin-1',
      hiddenReason: 'Spam link',
    });

    assert.equal(hidden.review.status, 'HIDDEN');
    assert.equal(hidden.review.hiddenBy, 'admin-1');
    assert.equal(hidden.review.hiddenReason, 'Spam link');
    assert.ok(hidden.review.hiddenAt instanceof Date);
    assert.equal(hidden.summary.ratingSum, 20);
    assert.equal(hidden.summary.totalReviews, 4);

    const restored = await restoreHiddenReviewWithAggregate(review4Id);
    assert.equal(restored.review.status, 'PUBLISHED');
    assert.equal(restored.review.hiddenBy, null);
    assert.equal(restored.summary.ratingSum, 24);
    assert.equal(restored.summary.totalReviews, 5);
  });

  test('6. Guards prevent negative counts and keep averageRating null when 0 reviews', async () => {
    await DoctorRatingSummary.create({
      doctorId: DOC_EMPTY,
      ratingSum: 0,
      totalReviews: 0,
      averageRating: null,
    });

    const after = await applyDelete(DOC_EMPTY, 5);
    assert.equal(after.ratingSum, 0);
    assert.equal(after.totalReviews, 0);
    assert.equal(after.averageRating, null);
    assert.equal(after.ratingDistribution[5], 0);
  });

  test('7. Concurrent writes: 10 parallel creations produce exact aggregate', async () => {
    const ratings = [1, 2, 3, 4, 5, 5, 4, 3, 2, 1]; // sum = 30, avg = 3.0
    await Promise.all(
      ratings.map((r, idx) =>
        createOrRestoreReview({
          appointmentId: `appt-conc-${RUN_ID}-${idx}`,
          doctorId: DOC_CONCURRENT,
          patientId: PATIENT_1,
          hospitalId: HOSP_1,
          rating: r,
          reviewerSnapshot: { displayName: 'Alice P.', avatarUrl: '' },
        })
      )
    );

    const summary = await DoctorRatingSummary.findOne({ doctorId: DOC_CONCURRENT }).lean();
    assert.equal(summary.totalReviews, 10);
    assert.equal(summary.ratingSum, 30);
    assert.ok(Math.abs(summary.averageRating - 3.0) < 1e-9);
    assert.deepEqual(summary.ratingDistribution, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2 });
  });

  test('8. Reconciliation & backfill rebuild from PUBLISHED reviews and never fabricate ratings', async () => {
    // Hide one review on DOC_MAIN (rating 4) so published should be 4 reviews summing to 20
    await hideReviewWithAggregate(review4Id, {
      hiddenBy: 'mod-1',
      hiddenReason: 'Audit test',
    });

    // Corrupt summary deliberately
    await DoctorRatingSummary.updateOne(
      { doctorId: DOC_MAIN },
      { $set: { ratingSum: 999, totalReviews: 99, averageRating: 1.23 } }
    );

    const reconciled = await reconcileDoctorRating(DOC_MAIN);
    assert.equal(reconciled.totalReviews, 4);
    assert.equal(reconciled.ratingSum, 20);
    assert.equal(reconciled.averageRating, 5);

    // Backfill default summary for a newly added doctor without reviews
    const newDocId = `test-rev-doc-backfill-${RUN_ID}`;
    doctorIdsToClean.push(newDocId);
    const hosp = await Hospital.create({
      name: `Test Rating Hospital ${RUN_ID}`,
      doctors: [{ doctorId: newDocId, name: 'Dr. New', specialization: 'General Medicine' }],
    });
    createdHospitalIds.push(hosp._id);

    const bf = await backfillDefaultSummaries();
    assert.ok(bf.totalChecked >= 1);

    const newSummary = await DoctorRatingSummary.findOne({ doctorId: newDocId }).lean();
    assert.ok(newSummary);
    assert.equal(newSummary.totalReviews, 0);
    assert.equal(newSummary.averageRating, null);

    // Calling reconcileAll is idempotent
    const allRes = await reconcileAll();
    assert.ok(allRes.totalDoctorsReconciled >= 3);
    const checkAgain = await DoctorRatingSummary.findOne({ doctorId: DOC_MAIN }).lean();
    assert.equal(checkAgain.totalReviews, 4);
    assert.equal(checkAgain.ratingSum, 20);
  });

  test('9. ReviewDismissal uniqueness and configurable cooldown hours', async () => {
    const apptId = `appt-dismiss-${RUN_ID}`;
    const dismissal = await ReviewDismissal.create({
      patientId: PATIENT_1,
      appointmentId: apptId,
      dismissedAt: new Date(Date.now() - 2 * 60 * 60 * 1000), // 2 hours ago
    });

    assert.equal(getDismissCooldownHours(), 24);
    assert.equal(isDismissalActive(dismissal), true);

    process.env.REVIEW_DISMISS_COOLDOWN_HOURS = '1';
    assert.equal(getDismissCooldownHours(), 1);
    assert.equal(isDismissalActive(dismissal), false);
    delete process.env.REVIEW_DISMISS_COOLDOWN_HOURS;

    await assert.rejects(
      () =>
        ReviewDismissal.create({
          patientId: PATIENT_1,
          appointmentId: apptId,
        }),
      (err) => err.code === 11000
    );
  });

  test('10. DoctorReview validation: strips HTML tags, enforces integer 1..5 and max 1000 chars', async () => {
    const doc = new DoctorReview({
      doctorId: DOC_EMPTY,
      patientId: PATIENT_1,
      appointmentId: `appt-val-${RUN_ID}`,
      hospitalId: HOSP_1,
      rating: 5,
      feedback: '  <b>Great</b> doctor <script>alert(1)</script>  ',
      reviewerSnapshot: { displayName: 'Alice' },
      publicConsentAt: new Date(),
    });
    await doc.validate();
    assert.equal(doc.feedback, 'Great doctor alert(1)');

    const floatRating = new DoctorReview({
      doctorId: DOC_EMPTY,
      patientId: PATIENT_1,
      appointmentId: `appt-val-float-${RUN_ID}`,
      hospitalId: HOSP_1,
      rating: 4.5,
      reviewerSnapshot: { displayName: 'Alice' },
      publicConsentAt: new Date(),
    });
    await assert.rejects(() => floatRating.validate(), /integer/i);

    const longFeedback = new DoctorReview({
      doctorId: DOC_EMPTY,
      patientId: PATIENT_1,
      appointmentId: `appt-val-long-${RUN_ID}`,
      hospitalId: HOSP_1,
      rating: 5,
      feedback: 'a'.repeat(1001),
      reviewerSnapshot: { displayName: 'Alice' },
      publicConsentAt: new Date(),
    });
    await assert.rejects(() => longFeedback.validate(), /1000/);
  });
});
