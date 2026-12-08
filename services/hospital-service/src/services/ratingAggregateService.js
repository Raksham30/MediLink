const mongoose = require('mongoose');
const DoctorReview = require('../models/DoctorReview');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const Hospital = require('../models/Hospital');

const VALID_RATINGS = [1, 2, 3, 4, 5];

function assertValidRating(rating) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    const err = new Error('Rating must be an integer between 1 and 5.');
    err.statusCode = 400;
    throw err;
  }
}

function emptyDistribution() {
  return { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
}

function defaultSummaryPayload(doctorId) {
  return {
    doctorId: String(doctorId).trim(),
    ratingSum: 0,
    totalReviews: 0,
    averageRating: null,
    ratingDistribution: emptyDistribution(),
  };
}

function isTransientTransactionError(err) {
  if (!err) return false;
  if (typeof err.hasErrorLabel === 'function') {
    if (
      err.hasErrorLabel('TransientTransactionError') ||
      err.hasErrorLabel('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }
  return err.code === 112 || err.codeName === 'WriteConflict';
}

function isTransactionUnsupportedError(err) {
  if (!err || !err.message) return false;
  return (
    err.message.includes('Transaction numbers are only allowed') ||
    err.message.includes('replica set') ||
    err.code === 20
  );
}

/**
 * Executes `work(session)` inside a MongoDB transaction when supported,
 * retrying transient WriteConflict errors and falling back to non-transactional
 * execution on standalone MongoDB instances.
 */
async function runWithTransaction(work, { maxRetries = 15 } = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let session = null;
    try {
      session = await mongoose.startSession();
      session.startTransaction();
      const result = await work(session);
      await session.commitTransaction();
      return result;
    } catch (err) {
      if (session) {
        await session.abortTransaction().catch(() => {});
      }
      if (isTransactionUnsupportedError(err)) {
        return work(null);
      }
      if (isTransientTransactionError(err) && attempt < maxRetries) {
        const delayMs = 10 + Math.floor(Math.random() * 25) * Math.min(attempt + 1, 5);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    } finally {
      if (session) {
        await session.endSession().catch(() => {});
      }
    }
  }
}

async function applyAddRating(doctorId, rating, session = null) {
  assertValidRating(rating);
  const cleanDoctorId = String(doctorId).trim();
  const ratingKey = String(rating);

  const distExpr = {};
  for (const r of VALID_RATINGS) {
    const key = String(r);
    distExpr[key] =
      key === ratingKey
        ? { $add: [{ $ifNull: [`$ratingDistribution.${key}`, 0] }, 1] }
        : { $ifNull: [`$ratingDistribution.${key}`, 0] };
  }

  const pipeline = [
    {
      $set: {
        doctorId: cleanDoctorId,
        ratingSum: { $add: [{ $ifNull: ['$ratingSum', 0] }, rating] },
        totalReviews: { $add: [{ $ifNull: ['$totalReviews', 0] }, 1] },
        ratingDistribution: distExpr,
      },
    },
    {
      $set: {
        averageRating: {
          $cond: [
            { $gt: ['$totalReviews', 0] },
            { $divide: ['$ratingSum', '$totalReviews'] },
            null,
          ],
        },
      },
    },
  ];

  const options = { new: true, upsert: true };
  if (session) options.session = session;

  try {
    return await DoctorRatingSummary.findOneAndUpdate(
      { doctorId: cleanDoctorId },
      pipeline,
      options
    );
  } catch (err) {
    // Concurrent first-time upsert race on unique doctorId
    if (err.code === 11000) {
      return DoctorRatingSummary.findOneAndUpdate(
        { doctorId: cleanDoctorId },
        pipeline,
        options
      );
    }
    throw err;
  }
}

async function applyRemoveRating(doctorId, rating, session = null) {
  assertValidRating(rating);
  const cleanDoctorId = String(doctorId).trim();
  const ratingKey = String(rating);

  const distExpr = {};
  for (const r of VALID_RATINGS) {
    const key = String(r);
    distExpr[key] =
      key === ratingKey
        ? {
            $max: [
              0,
              { $subtract: [{ $ifNull: [`$ratingDistribution.${key}`, 0] }, 1] },
            ],
          }
        : { $ifNull: [`$ratingDistribution.${key}`, 0] };
  }

  const pipeline = [
    {
      $set: {
        doctorId: cleanDoctorId,
        ratingSum: {
          $max: [0, { $subtract: [{ $ifNull: ['$ratingSum', 0] }, rating] }],
        },
        totalReviews: {
          $max: [0, { $subtract: [{ $ifNull: ['$totalReviews', 0] }, 1] }],
        },
        ratingDistribution: distExpr,
      },
    },
    {
      $set: {
        averageRating: {
          $cond: [
            { $gt: ['$totalReviews', 0] },
            { $divide: ['$ratingSum', '$totalReviews'] },
            null,
          ],
        },
      },
    },
  ];

  const options = { new: true };
  if (session) options.session = session;

  return DoctorRatingSummary.findOneAndUpdate(
    { doctorId: cleanDoctorId },
    pipeline,
    options
  );
}

async function applyCreate(doctorId, rating, session = null) {
  return applyAddRating(doctorId, rating, session);
}

async function applyRestore(doctorId, rating, session = null) {
  return applyAddRating(doctorId, rating, session);
}

async function applyDelete(doctorId, rating, session = null) {
  return applyRemoveRating(doctorId, rating, session);
}

async function applyHide(doctorId, rating, session = null) {
  return applyRemoveRating(doctorId, rating, session);
}

async function applyEdit(doctorId, oldRating, newRating, session = null) {
  assertValidRating(oldRating);
  assertValidRating(newRating);
  const cleanDoctorId = String(doctorId).trim();

  if (oldRating === newRating) {
    const query = DoctorRatingSummary.findOne({ doctorId: cleanDoctorId });
    if (session) query.session(session);
    return query;
  }

  const oldKey = String(oldRating);
  const newKey = String(newRating);

  const distExpr = {};
  for (const r of VALID_RATINGS) {
    const key = String(r);
    if (key === oldKey) {
      distExpr[key] = {
        $max: [
          0,
          { $subtract: [{ $ifNull: [`$ratingDistribution.${key}`, 0] }, 1] },
        ],
      };
    } else if (key === newKey) {
      distExpr[key] = {
        $add: [{ $ifNull: [`$ratingDistribution.${key}`, 0] }, 1],
      };
    } else {
      distExpr[key] = { $ifNull: [`$ratingDistribution.${key}`, 0] };
    }
  }

  const pipeline = [
    {
      $set: {
        doctorId: cleanDoctorId,
        ratingSum: {
          $max: [
            0,
            {
              $add: [
                { $subtract: [{ $ifNull: ['$ratingSum', 0] }, oldRating] },
                newRating,
              ],
            },
          ],
        },
        totalReviews: { $max: [0, { $ifNull: ['$totalReviews', 0] }] },
        ratingDistribution: distExpr,
      },
    },
    {
      $set: {
        averageRating: {
          $cond: [
            { $gt: ['$totalReviews', 0] },
            { $divide: ['$ratingSum', '$totalReviews'] },
            null,
          ],
        },
      },
    },
  ];

  const options = { new: true };
  if (session) options.session = session;

  return DoctorRatingSummary.findOneAndUpdate(
    { doctorId: cleanDoctorId },
    pipeline,
    options
  );
}

/**
 * Creates a new review or restores/replaces a previously DELETED review
 * for the same appointmentId without violating the unique appointmentId index.
 */
async function createOrRestoreReview({
  appointmentId,
  doctorId,
  patientId,
  hospitalId,
  isCaregiverReview = false,
  rating,
  feedback = '',
  reviewerSnapshot,
  publicConsentAt = new Date(),
}) {
  assertValidRating(rating);
  const cleanAppointmentId = String(appointmentId).trim();
  const cleanDoctorId = String(doctorId).trim();

  return runWithTransaction(async (session) => {
    const findQuery = DoctorReview.findOne({ appointmentId: cleanAppointmentId });
    if (session) findQuery.session(session);
    const existing = await findQuery;

    const now = new Date();

    if (existing) {
      if (existing.status !== 'DELETED') {
        const conflict = new Error('A review already exists for this appointment.');
        conflict.statusCode = 409;
        throw conflict;
      }

      existing.doctorId = cleanDoctorId;
      existing.patientId = String(patientId).trim();
      existing.hospitalId = String(hospitalId).trim();
      existing.isCaregiverReview = Boolean(isCaregiverReview);
      existing.rating = rating;
      existing.feedback = feedback;
      existing.reviewerSnapshot = reviewerSnapshot;
      existing.status = 'PUBLISHED';
      existing.version = (existing.version || 1) + 1;
      existing.publicConsentAt = publicConsentAt;
      existing.publishedAt = now;
      existing.editedAt = now;
      existing.deletedAt = null;
      existing.hiddenBy = null;
      existing.hiddenAt = null;
      existing.hiddenReason = null;

      await existing.save(session ? { session } : undefined);
      const summary = await applyRestore(cleanDoctorId, rating, session);
      return { review: existing, summary, restored: true };
    }

    try {
      const created = await DoctorReview.create(
        [
          {
            appointmentId: cleanAppointmentId,
            doctorId: cleanDoctorId,
            patientId: String(patientId).trim(),
            hospitalId: String(hospitalId).trim(),
            isCaregiverReview: Boolean(isCaregiverReview),
            rating,
            feedback,
            reviewerSnapshot,
            isVerifiedAppointment: true,
            status: 'PUBLISHED',
            version: 1,
            publicConsentAt,
            publishedAt: now,
          },
        ],
        session ? { session } : undefined
      );

      const review = created[0];
      const summary = await applyCreate(cleanDoctorId, rating, session);
      return { review, summary, restored: false };
    } catch (err) {
      if (err.code === 11000) {
        // Handle race where a DELETED record or concurrent submission exists
        const raceQuery = DoctorReview.findOne({ appointmentId: cleanAppointmentId });
        if (session) raceQuery.session(session);
        const concurrent = await raceQuery;

        if (concurrent && concurrent.status === 'DELETED') {
          concurrent.rating = rating;
          concurrent.feedback = feedback;
          concurrent.reviewerSnapshot = reviewerSnapshot;
          concurrent.status = 'PUBLISHED';
          concurrent.version = (concurrent.version || 1) + 1;
          concurrent.publicConsentAt = publicConsentAt;
          concurrent.publishedAt = now;
          concurrent.editedAt = now;
          concurrent.deletedAt = null;
          await concurrent.save(session ? { session } : undefined);
          const summary = await applyRestore(cleanDoctorId, rating, session);
          return { review: concurrent, summary, restored: true };
        }

        const conflict = new Error('A review already exists for this appointment.');
        conflict.statusCode = 409;
        throw conflict;
      }
      throw err;
    }
  });
}

async function editReviewWithAggregate({ reviewId, rating, feedback }) {
  if (rating !== undefined) {
    assertValidRating(rating);
  }

  return runWithTransaction(async (session) => {
    const query = DoctorReview.findById(reviewId);
    if (session) query.session(session);
    const review = await query;

    if (!review || review.status === 'DELETED') {
      const notFound = new Error('Review not found.');
      notFound.statusCode = 404;
      throw notFound;
    }

    const oldRating = review.rating;
    const newRating = rating !== undefined ? rating : oldRating;

    review.rating = newRating;
    if (feedback !== undefined) {
      review.feedback = feedback;
    }
    review.editedAt = new Date();
    review.version = (review.version || 1) + 1;

    await review.save(session ? { session } : undefined);

    let summary = null;
    if (review.status === 'PUBLISHED') {
      summary = await applyEdit(review.doctorId, oldRating, newRating, session);
    }

    return { review, summary };
  });
}

async function softDeleteReviewWithAggregate(reviewId) {
  return runWithTransaction(async (session) => {
    const query = DoctorReview.findById(reviewId);
    if (session) query.session(session);
    const review = await query;

    if (!review || review.status === 'DELETED') {
      const notFound = new Error('Review not found.');
      notFound.statusCode = 404;
      throw notFound;
    }

    const wasPublished = review.status === 'PUBLISHED';
    const oldRating = review.rating;

    // Data retention policy: neutralize written feedback immediately on soft delete
    // while retaining the logical appointmentId record to prevent duplicate reviews
    // and support safe restoration if the patient re-reviews the same appointment.
    review.status = 'DELETED';
    review.deletedAt = new Date();
    review.feedback = '';
    await review.save(session ? { session } : undefined);

    let summary = null;
    if (wasPublished) {
      summary = await applyDelete(review.doctorId, oldRating, session);
    }

    return { review, summary };
  });
}

async function hideReviewWithAggregate(reviewId, { hiddenBy = 'moderator', hiddenReason = '' } = {}) {
  return runWithTransaction(async (session) => {
    const query = DoctorReview.findById(reviewId);
    if (session) query.session(session);
    const review = await query;

    if (!review || review.status === 'DELETED') {
      const notFound = new Error('Review not found.');
      notFound.statusCode = 404;
      throw notFound;
    }

    const wasPublished = review.status === 'PUBLISHED';
    const oldRating = review.rating;

    review.status = 'HIDDEN';
    review.hiddenBy = String(hiddenBy).trim();
    review.hiddenAt = new Date();
    review.hiddenReason = hiddenReason ? String(hiddenReason).trim() : null;
    await review.save(session ? { session } : undefined);

    let summary = null;
    if (wasPublished) {
      summary = await applyHide(review.doctorId, oldRating, session);
    }

    return { review, summary };
  });
}

async function restoreHiddenReviewWithAggregate(reviewId) {
  return runWithTransaction(async (session) => {
    const query = DoctorReview.findById(reviewId);
    if (session) query.session(session);
    const review = await query;

    if (!review || review.status === 'DELETED') {
      const notFound = new Error('Review not found.');
      notFound.statusCode = 404;
      throw notFound;
    }

    if (review.status === 'PUBLISHED') {
      const summary = await DoctorRatingSummary.findOne({ doctorId: review.doctorId });
      return { review, summary };
    }

    review.status = 'PUBLISHED';
    review.hiddenBy = null;
    review.hiddenAt = null;
    review.hiddenReason = null;
    await review.save(session ? { session } : undefined);

    const summary = await applyRestore(review.doctorId, review.rating, session);
    return { review, summary };
  });
}

/**
 * Idempotently rebuilds a single doctor's rating summary strictly from PUBLISHED reviews.
 */
async function reconcileDoctorRating(doctorId) {
  const cleanDoctorId = String(doctorId).trim();

  const rows = await DoctorReview.aggregate([
    { $match: { doctorId: cleanDoctorId, status: 'PUBLISHED' } },
    {
      $group: {
        _id: '$rating',
        count: { $sum: 1 },
      },
    },
  ]);

  const distribution = emptyDistribution();
  let totalReviews = 0;
  let ratingSum = 0;

  for (const row of rows) {
    const r = row._id;
    const c = row.count || 0;
    if (VALID_RATINGS.includes(r) && c > 0) {
      distribution[r] = c;
      totalReviews += c;
      ratingSum += r * c;
    }
  }

  const averageRating = totalReviews > 0 ? ratingSum / totalReviews : null;

  return DoctorRatingSummary.findOneAndUpdate(
    { doctorId: cleanDoctorId },
    {
      $set: {
        doctorId: cleanDoctorId,
        ratingSum,
        totalReviews,
        averageRating,
        ratingDistribution: distribution,
      },
    },
    { new: true, upsert: true }
  );
}

/**
 * Idempotently reconciles rating summaries across all doctors found in
 * Hospital.doctors, DoctorReview, and DoctorRatingSummary.
 */
async function reconcileAll() {
  const [hospitals, reviewDoctorIds, summaryDoctorIds] = await Promise.all([
    Hospital.find({}).select('doctors.doctorId').lean(),
    DoctorReview.distinct('doctorId'),
    DoctorRatingSummary.distinct('doctorId'),
  ]);

  const doctorIdSet = new Set();
  for (const h of hospitals) {
    for (const d of h.doctors || []) {
      if (d.doctorId) doctorIdSet.add(String(d.doctorId).trim());
    }
  }
  for (const id of reviewDoctorIds) {
    if (id) doctorIdSet.add(String(id).trim());
  }
  for (const id of summaryDoctorIds) {
    if (id) doctorIdSet.add(String(id).trim());
  }

  const results = [];
  for (const doctorId of doctorIdSet) {
    const updated = await reconcileDoctorRating(doctorId);
    results.push(updated);
  }

  return {
    totalDoctorsReconciled: results.length,
    summaries: results,
  };
}

/**
 * Idempotently creates default empty rating summaries for existing doctors
 * that do not yet have a DoctorRatingSummary record. Never overwrites existing ratings.
 */
async function backfillDefaultSummaries() {
  const hospitals = await Hospital.find({}).select('doctors.doctorId').lean();
  const doctorIds = new Set();

  for (const h of hospitals) {
    for (const d of h.doctors || []) {
      if (d.doctorId) doctorIds.add(String(d.doctorId).trim());
    }
  }

  if (doctorIds.size === 0) {
    return { totalChecked: 0, insertedCount: 0 };
  }

  const ops = Array.from(doctorIds).map((doctorId) => ({
    updateOne: {
      filter: { doctorId },
      update: { $setOnInsert: defaultSummaryPayload(doctorId) },
      upsert: true,
    },
  }));

  const result = await DoctorRatingSummary.bulkWrite(ops, { ordered: false });
  return {
    totalChecked: doctorIds.size,
    insertedCount: result.upsertedCount || 0,
  };
}

module.exports = {
  applyCreate,
  applyEdit,
  applyDelete,
  applyHide,
  applyRestore,
  createOrRestoreReview,
  editReviewWithAggregate,
  softDeleteReviewWithAggregate,
  hideReviewWithAggregate,
  restoreHiddenReviewWithAggregate,
  reconcileDoctorRating,
  reconcileAll,
  backfillDefaultSummaries,
  runWithTransaction,
  defaultSummaryPayload,
};
