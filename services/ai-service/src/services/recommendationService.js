const { getAiConfig } = require('../config/env');
const hospitalClient = require('./hospitalClient');
const appointmentClient = require('./appointmentClient');
const { mapSpecializationsToCategories } = require('./specializationMapper');

function hasValidLocation(location) {
  if (!location || typeof location !== 'object') return false;
  const hasCoords =
    location.lat !== undefined &&
    location.lng !== undefined &&
    location.lat !== null &&
    location.lng !== null &&
    location.lat !== '' &&
    location.lng !== '' &&
    Number.isFinite(Number(location.lat)) &&
    Number.isFinite(Number(location.lng)) &&
    !(Number(location.lat) === 0 && Number(location.lng) === 0);

  if (hasCoords) return true;

  return Boolean(
    (typeof location.cityId === 'string' && location.cityId.trim()) ||
      (typeof location.city === 'string' && location.city.trim()) ||
      (typeof location.stateCode === 'string' && location.stateCode.trim()) ||
      (typeof location.state === 'string' && location.state.trim())
  );
}

function normalizeWeights(weights = {}) {
  const r = Number.isFinite(Number(weights.rating)) && Number(weights.rating) >= 0 ? Number(weights.rating) : 0.4;
  const d = Number.isFinite(Number(weights.distance)) && Number(weights.distance) >= 0 ? Number(weights.distance) : 0.3;
  const a = Number.isFinite(Number(weights.availability)) && Number(weights.availability) >= 0 ? Number(weights.availability) : 0.2;
  const e = Number.isFinite(Number(weights.experience)) && Number(weights.experience) >= 0 ? Number(weights.experience) : 0.1;

  const sum = r + d + a + e;
  if (sum <= 0) {
    return { rating: 0.4, distance: 0.3, availability: 0.2, experience: 0.1 };
  }
  return {
    rating: r / sum,
    distance: d / sum,
    availability: a / sum,
    experience: e / sum,
  };
}

function computeBayesianRating({
  candidate,
  globalAvg,
  bayesianM,
  neutralPrior,
  demoRankingMode,
}) {
  const prior = typeof globalAvg === 'number' && Number.isFinite(globalAvg) ? globalAvg : neutralPrior;

  if (
    candidate.isGenuineRating &&
    typeof candidate.reviewCount === 'number' &&
    candidate.reviewCount > 0 &&
    typeof candidate.rating === 'number'
  ) {
    const bayesian =
      (candidate.reviewCount * candidate.rating + bayesianM * prior) /
      (candidate.reviewCount + bayesianM);
    return {
      score: Math.min(1, Math.max(0, bayesian / 5)),
      displayRating: candidate.rating,
      reviewCount: candidate.reviewCount,
      ratingLabel: String(candidate.rating),
      isSampleRating: false,
    };
  }

  if (demoRankingMode && candidate.isDemoRating && typeof candidate.demoRating === 'number') {
    const syntheticCount = 5;
    const bayesian =
      (syntheticCount * candidate.demoRating + bayesianM * prior) /
      (syntheticCount + bayesianM);
    return {
      score: Math.min(1, Math.max(0, bayesian / 5)),
      displayRating: candidate.demoRating,
      reviewCount: 0,
      ratingLabel: 'Sample rating',
      isSampleRating: true,
    };
  }

  return {
    score: Math.min(1, Math.max(0, prior / 5)),
    displayRating: null,
    reviewCount: 0,
    ratingLabel: 'Not rated yet',
    isSampleRating: false,
  };
}

function computeDistanceScore(distanceKm, decayKm = 10) {
  if (typeof distanceKm === 'number' && Number.isFinite(distanceKm) && distanceKm >= 0) {
    return 1 / (1 + distanceKm / decayKm);
  }
  return 0.5;
}

function computeAvailabilityScore(slot, availabilityDegraded) {
  if (availabilityDegraded) return 0.5;
  if (!slot) return 0.0;
  if (slot.daysFromToday === 0) return 1.0;
  if (slot.daysFromToday === 1) return 0.8;
  if (slot.daysFromToday <= 3) return 0.6;
  return 0.35;
}

function computeExperienceScore(experienceYears) {
  if (typeof experienceYears === 'number' && Number.isFinite(experienceYears) && experienceYears >= 0) {
    return Math.min(experienceYears / 20, 1);
  }
  return 0.5;
}

function buildRecommendationReasons({ candidate, slot, ratingInfo }) {
  const reasons = ['Matches the suggested specialization'];
  if (typeof candidate.distanceKm === 'number' && candidate.distanceKm <= 10) {
    reasons.push('Nearby hospital');
  }
  if (slot && typeof slot.daysFromToday === 'number' && slot.daysFromToday <= 1) {
    reasons.push('Earlier appointment availability');
  }
  if (
    !ratingInfo.isSampleRating &&
    typeof ratingInfo.displayRating === 'number' &&
    ratingInfo.displayRating >= 4.0 &&
    ratingInfo.reviewCount >= 3
  ) {
    reasons.push('Highly rated by verified patients');
  }
  return reasons;
}

async function getDoctorRecommendations({
  specializations = [],
  urgency = 'ROUTINE_CONSULTATION',
  emergencyWarningDetected = false,
  location = null,
  offset = 0,
  limit,
  demoRankingMode,
  timezoneOffset,
  clients = {},
  configOverride = {},
} = {}) {
  const config = { ...getAiConfig(), ...configOverride };
  const hClient = clients.hospitalClient || hospitalClient;
  const aClient = clients.appointmentClient || appointmentClient;

  // 1. Urgency & safety suppression
  if (
    emergencyWarningDetected ||
    urgency === 'EMERGENCY' ||
    urgency === 'URGENT_CARE'
  ) {
    return {
      status: 'SUPPRESSED_BY_URGENCY',
      recommendations: [],
      totalCandidates: 0,
      hasMore: false,
      demoRankingMode: false,
      availabilityDegraded: false,
    };
  }

  // 2. Location check
  if (!hasValidLocation(location)) {
    return {
      status: 'LOCATION_NEEDED',
      recommendations: [],
      totalCandidates: 0,
      hasMore: false,
      demoRankingMode: false,
      availabilityDegraded: false,
    };
  }

  // 3. Specialization mapping against real Hospital Service categories
  const { matchedSpecializations, categoryIds } = await mapSpecializationsToCategories(
    specializations,
    hClient
  );

  if (matchedSpecializations.length === 0) {
    return {
      status: 'NO_MATCHING_SPECIALISTS',
      recommendations: [],
      totalCandidates: 0,
      hasMore: false,
      demoRankingMode: false,
      availabilityDegraded: false,
    };
  }

  // 4. Shortlist up to candidateShortlistLimit (30) from Hospital Service
  const candidatePayload = await hClient.getRecommendationCandidates({
    categoryIds,
    specializations: matchedSpecializations,
    location,
    limit: config.candidateShortlistLimit,
  });

  const candidates = Array.isArray(candidatePayload?.candidates)
    ? candidatePayload.candidates
    : [];

  if (candidates.length === 0) {
    return {
      status: 'NO_MATCHING_SPECIALISTS',
      recommendations: [],
      totalCandidates: 0,
      hasMore: false,
      demoRankingMode: false,
      availabilityDegraded: false,
    };
  }

  // 5. Batch availability from Appointment Service (graceful degradation if down)
  const doctorIds = [...new Set(candidates.map((c) => c.doctorId).filter(Boolean))];
  let availabilityMap = {};
  let availabilityDegraded = false;
  try {
    availabilityMap = await aClient.getBatchAvailability({
      doctorIds,
      daysAhead: 7,
      timezoneOffset,
    });
  } catch {
    availabilityDegraded = true;
    availabilityMap = {};
  }

  const weights = normalizeWeights(config.rankingWeights);
  const useDemoRatings =
    typeof demoRankingMode === 'boolean' ? demoRankingMode : config.includeDemoRatings;
  const globalAvg = candidatePayload?.globalRatingPrior?.globalAvg ?? null;

  // 6. Score & rank deterministically
  const scored = candidates.map((c) => {
    const slot = availabilityDegraded ? null : availabilityMap[c.doctorId] || null;
    const ratingInfo = computeBayesianRating({
      candidate: c,
      globalAvg,
      bayesianM: config.bayesianM,
      neutralPrior: config.bayesianNeutralPrior,
      demoRankingMode: useDemoRatings,
    });
    const distScore = computeDistanceScore(c.distanceKm, config.distanceDecayKm);
    const availScore = computeAvailabilityScore(slot, availabilityDegraded);
    const expScore = computeExperienceScore(c.experienceYears);

    const rawScore =
      weights.rating * ratingInfo.score +
      weights.distance * distScore +
      weights.availability * availScore +
      weights.experience * expScore;

    const finalScore = Math.round(rawScore * 1e6) / 1e6;

    return {
      doctorId: c.doctorId,
      hospitalId: c.hospitalId,
      categoryId: c.categoryId || null,
      name: c.name,
      photoUrl: c.photoUrl || null,
      specialization: c.specialization,
      hospitalName: c.hospitalName,
      rating: ratingInfo.displayRating,
      ratingLabel: ratingInfo.ratingLabel,
      reviewCount: ratingInfo.reviewCount,
      isSampleRating: ratingInfo.isSampleRating,
      experienceYears: c.experienceYears ?? null,
      distanceKm: typeof c.distanceKm === 'number' ? c.distanceKm : null,
      distanceMode: c.distanceMode || null,
      fee: c.fee || null,
      nextAvailableSlot: slot,
      availabilityStatus: availabilityDegraded
        ? 'UNAVAILABLE'
        : slot
        ? 'AVAILABLE'
        : 'NO_SLOTS_IN_WINDOW',
      recommendationReasons: buildRecommendationReasons({
        candidate: c,
        slot,
        ratingInfo,
      }),
      isDemo: Boolean(c.isDemo),
      _score: finalScore,
    };
  });

  scored.sort((a, b) => {
    if (b._score !== a._score) return b._score - a._score;
    const docCmp = String(a.doctorId).localeCompare(String(b.doctorId));
    if (docCmp !== 0) return docCmp;
    return String(a.hospitalId).localeCompare(String(b.hospitalId));
  });

  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  const safeLimit = Math.min(
    30,
    Math.max(1, Number.parseInt(limit, 10) || config.recommendationLimit)
  );

  const pageItems = scored.slice(safeOffset, safeOffset + safeLimit).map((item) => {
    const { _score, ...publicItem } = item;
    return publicItem;
  });

  return {
    status: 'OK',
    recommendations: pageItems,
    totalCandidates: scored.length,
    offset: safeOffset,
    limit: safeLimit,
    hasMore: safeOffset + pageItems.length < scored.length,
    demoRankingMode: useDemoRatings,
    availabilityDegraded,
  };
}

module.exports = {
  hasValidLocation,
  normalizeWeights,
  computeBayesianRating,
  computeDistanceScore,
  computeAvailabilityScore,
  computeExperienceScore,
  getDoctorRecommendations,
};
