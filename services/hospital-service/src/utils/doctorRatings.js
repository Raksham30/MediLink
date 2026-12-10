const DoctorRatingSummary = require('../models/DoctorRatingSummary');

/**
 * Formats a DoctorRatingSummary document into a compact public ratingSummary.
 * Never returns a fake 0.0 or 5.0 when totalReviews === 0.
 */
function formatCompactRatingSummary(summary) {
  const totalReviews = Number(summary?.totalReviews || 0);
  if (totalReviews <= 0) {
    return {
      averageRating: null,
      totalReviews: 0,
    };
  }

  const rawAverage =
    typeof summary.averageRating === 'number'
      ? summary.averageRating
      : typeof summary.ratingSum === 'number'
      ? summary.ratingSum / totalReviews
      : null;

  return {
    averageRating: rawAverage !== null ? Math.round(rawAverage * 10) / 10 : null,
    totalReviews,
  };
}

/**
 * Sorts doctors by Highest Rated:
 * - Rated doctors (totalReviews > 0 && averageRating !== null) first
 * - Higher averageRating first
 * - Tie-break by higher totalReviews
 * - Unrated doctors last, sorted alphabetically by name
 */
function sortDoctorsByRating(doctors = []) {
  return [...doctors].sort((a, b) => {
    const aSummary = a?.ratingSummary;
    const bSummary = b?.ratingSummary;
    const aRated =
      Boolean(aSummary) &&
      Number(aSummary.totalReviews || 0) > 0 &&
      typeof aSummary.averageRating === 'number';
    const bRated =
      Boolean(bSummary) &&
      Number(bSummary.totalReviews || 0) > 0 &&
      typeof bSummary.averageRating === 'number';

    if (aRated !== bRated) {
      return aRated ? -1 : 1;
    }

    if (aRated && bRated) {
      if (bSummary.averageRating !== aSummary.averageRating) {
        return bSummary.averageRating - aSummary.averageRating;
      }
      if (bSummary.totalReviews !== aSummary.totalReviews) {
        return bSummary.totalReviews - aSummary.totalReviews;
      }
    }

    return String(a?.name || '').localeCompare(String(b?.name || ''));
  });
}

/**
 * Batch-attaches ratingSummary ({ averageRating, totalReviews }) to all doctors
 * across one or more formatted hospital objects in a single DB query (no N+1).
 */
async function attachDoctorRatingSummaries(
  hospitals,
  { sortByRating = false } = {}
) {
  const list = Array.isArray(hospitals) ? hospitals : [hospitals];
  const doctorIds = new Set();

  for (const hosp of list) {
    for (const doc of hosp?.doctors || []) {
      if (doc?.doctorId) doctorIds.add(doc.doctorId);
    }
  }

  const summaryMap = new Map();
  if (doctorIds.size > 0) {
    const summaries = await DoctorRatingSummary.find({
      doctorId: { $in: Array.from(doctorIds) },
    })
      .select('doctorId averageRating totalReviews ratingSum')
      .lean();

    for (const s of summaries) {
      summaryMap.set(s.doctorId, formatCompactRatingSummary(s));
    }
  }

  const emptySummary = { averageRating: null, totalReviews: 0 };

  for (const hosp of list) {
    if (!Array.isArray(hosp?.doctors)) continue;
    hosp.doctors = hosp.doctors.map((doc) => ({
      ...doc,
      ratingSummary: summaryMap.get(doc.doctorId) || { ...emptySummary },
    }));
    if (sortByRating) {
      hosp.doctors = sortDoctorsByRating(hosp.doctors);
    }
  }

  return Array.isArray(hospitals) ? list : list[0];
}

module.exports = {
  formatCompactRatingSummary,
  sortDoctorsByRating,
  attachDoctorRatingSummaries,
};
