const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const app = require('../src/app');
const Conversation = require('../src/models/Conversation');
const Message = require('../src/models/Message');
const {
  clearCategoryCache,
  mapSpecializationsToCategories,
} = require('../src/services/specializationMapper');
const {
  normalizeWeights,
  computeBayesianRating,
  computeDistanceScore,
  computeAvailabilityScore,
  computeExperienceScore,
  getDoctorRecommendations,
} = require('../src/services/recommendationService');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

function signToken(userId = 'patient-1') {
  return jwt.sign({ userId, role: 'patient', name: 'Test Patient' }, JWT_SECRET, {
    expiresIn: '1h',
  });
}

function makeMockHospitalClient(candidates, globalAvg = 4.0) {
  return {
    async getCategories() {
      return [
        { name: 'General Medicine', categoryIds: ['cat-gm'] },
        { name: 'Dermatology', categoryIds: ['cat-derm'] },
        { name: 'Cardiology', categoryIds: ['cat-card'] },
        { name: 'Orthopedics', categoryIds: ['cat-ortho'] },
        { name: 'Ophthalmology', categoryIds: ['cat-oph'] },
        { name: 'ENT', categoryIds: ['cat-ent'] },
      ];
    },
    async getRecommendationCandidates({ categoryIds, specializations }) {
      const catSet = new Set(categoryIds || []);
      const specSet = new Set((specializations || []).map((s) => s.toLowerCase()));
      const filtered = candidates.filter(
        (c) =>
          (c.categoryId && catSet.has(c.categoryId)) ||
          specSet.has(String(c.specialization || '').toLowerCase())
      );
      return {
        candidates: filtered,
        globalRatingPrior: { globalAvg, totalGenuineReviews: 20 },
      };
    },
  };
}

function makeMockAppointmentClient(availabilityMap) {
  return {
    async getBatchAvailability() {
      return availabilityMap;
    },
  };
}

describe('Phase 6B — Specialization Mapping, Ranking & Recommendations', () => {
  afterEach(() => {
    clearCategoryCache();
  });

  it('maps specialization aliases to real categories and drops unsupported strings', async () => {
    const hClient = makeMockHospitalClient([]);
    const mapped = await mapSpecializationsToCategories(
      ['General Physician', 'Skin Specialist', 'Heart Specialist', 'Bone Specialist', 'Eye Specialist', 'Ear Nose Throat', 'Astrology'],
      hClient
    );

    assert.deepEqual(mapped.matchedSpecializations, [
      'General Medicine',
      'Dermatology',
      'Cardiology',
      'Orthopedics',
      'Ophthalmology',
      'ENT',
    ]);
    assert.deepEqual(mapped.droppedSpecializations, ['Astrology']);
  });

  it('returns NO_MATCHING_SPECIALISTS for unsupported specializations', async () => {
    const res = await getDoctorRecommendations({
      specializations: ['NonExistentSpecialty'],
      location: { mode: 'city', city: 'Mumbai' },
      clients: {
        hospitalClient: makeMockHospitalClient([]),
        appointmentClient: makeMockAppointmentClient({}),
      },
    });
    assert.equal(res.status, 'NO_MATCHING_SPECIALISTS');
    assert.deepEqual(res.recommendations, []);
  });

  it('returns LOCATION_NEEDED when location is missing', async () => {
    const res = await getDoctorRecommendations({
      specializations: ['General Medicine'],
      location: null,
      clients: {
        hospitalClient: makeMockHospitalClient([]),
        appointmentClient: makeMockAppointmentClient({}),
      },
    });
    assert.equal(res.status, 'LOCATION_NEEDED');
    assert.deepEqual(res.recommendations, []);
  });

  it('suppresses recommendations for EMERGENCY and URGENT_CARE', async () => {
    for (const urgency of ['EMERGENCY', 'URGENT_CARE']) {
      const res = await getDoctorRecommendations({
        specializations: ['Cardiology'],
        urgency,
        emergencyWarningDetected: urgency === 'EMERGENCY',
        location: { mode: 'gps', lat: 19.076, lng: 72.8777 },
      });
      assert.equal(res.status, 'SUPPRESSED_BY_URGENCY');
      assert.deepEqual(res.recommendations, []);
    }
  });

  it('computes Bayesian rating, hides internal prior for unrated doctors, and separates demo ratings', () => {
    const genuine = computeBayesianRating({
      candidate: { isGenuineRating: true, reviewCount: 10, rating: 5.0 },
      globalAvg: 4.0,
      bayesianM: 10,
      neutralPrior: 3.5,
      demoRankingMode: false,
    });
    assert.equal(genuine.displayRating, 5.0);
    assert.equal(genuine.isSampleRating, false);
    assert.equal(genuine.score, (10 * 5 + 10 * 4) / 20 / 5);

    const unrated = computeBayesianRating({
      candidate: { isGenuineRating: false, reviewCount: 0, rating: null },
      globalAvg: 4.0,
      bayesianM: 10,
      neutralPrior: 3.5,
      demoRankingMode: false,
    });
    assert.equal(unrated.displayRating, null);
    assert.equal(unrated.ratingLabel, 'Not rated yet');
    assert.equal(unrated.score, 4.0 / 5);

    // Demo rating ignored when demoRankingMode is false
    const demoIgnored = computeBayesianRating({
      candidate: { isGenuineRating: false, isDemoRating: true, demoRating: 4.9 },
      globalAvg: 4.0,
      bayesianM: 10,
      neutralPrior: 3.5,
      demoRankingMode: false,
    });
    assert.equal(demoIgnored.displayRating, null);
    assert.equal(demoIgnored.isSampleRating, false);

    // Demo rating used and labelled only when demoRankingMode is true
    const demoEnabled = computeBayesianRating({
      candidate: { isGenuineRating: false, isDemoRating: true, demoRating: 4.9 },
      globalAvg: 4.0,
      bayesianM: 10,
      neutralPrior: 3.5,
      demoRankingMode: true,
    });
    assert.equal(demoEnabled.displayRating, 4.9);
    assert.equal(demoEnabled.ratingLabel, 'Sample rating');
    assert.equal(demoEnabled.isSampleRating, true);
  });

  it('computes distance, availability, experience, and normalizes custom weights', () => {
    assert.equal(computeDistanceScore(0, 10), 1);
    assert.equal(computeDistanceScore(10, 10), 0.5);
    assert.equal(computeDistanceScore(null, 10), 0.5);

    assert.equal(computeAvailabilityScore({ daysFromToday: 0 }, false), 1.0);
    assert.equal(computeAvailabilityScore({ daysFromToday: 1 }, false), 0.8);
    assert.equal(computeAvailabilityScore({ daysFromToday: 3 }, false), 0.6);
    assert.equal(computeAvailabilityScore({ daysFromToday: 5 }, false), 0.35);
    assert.equal(computeAvailabilityScore(null, false), 0.0);
    assert.equal(computeAvailabilityScore(null, true), 0.5);

    assert.equal(computeExperienceScore(20), 1);
    assert.equal(computeExperienceScore(10), 0.5);
    assert.equal(computeExperienceScore(null), 0.5);

    const w = normalizeWeights({ rating: 2, distance: 1, availability: 1, experience: 0 });
    assert.equal(w.rating + w.distance + w.availability + w.experience, 1);
    assert.equal(w.rating, 0.5);
  });

  it('ensures an unrelated high-rated specialist never outranks a suitable specialist', async () => {
    const candidates = [
      {
        doctorId: 'doc-card-perfect',
        hospitalId: 'hosp-1',
        hospitalName: 'Heart Care',
        categoryId: 'cat-card',
        name: 'Dr. Top Cardiologist',
        specialization: 'Cardiology',
        experienceYears: 20,
        rating: 5.0,
        reviewCount: 100,
        isGenuineRating: true,
        distanceKm: 1,
        distanceMode: 'gps',
        fee: { amount: 50000, currency: 'INR', feeSource: 'doctor' },
      },
      {
        doctorId: 'doc-derm-1',
        hospitalId: 'hosp-1',
        hospitalName: 'Skin Clinic',
        categoryId: 'cat-derm',
        name: 'Dr. Dermatologist',
        specialization: 'Dermatology',
        experienceYears: 3,
        rating: null,
        reviewCount: 0,
        isGenuineRating: false,
        distanceKm: 8,
        distanceMode: 'gps',
        fee: { amount: 30000, currency: 'INR', feeSource: 'doctor' },
      },
    ];

    const res = await getDoctorRecommendations({
      specializations: ['Skin Specialist'],
      location: { mode: 'gps', lat: 19.076, lng: 72.8777 },
      clients: {
        hospitalClient: makeMockHospitalClient(candidates),
        appointmentClient: makeMockAppointmentClient({
          'doc-card-perfect': { daysFromToday: 0, date: '2026-12-09', time: '09:00 AM' },
          'doc-derm-1': { daysFromToday: 1, date: '2026-12-10', time: '10:00 AM' },
        }),
      },
    });

    assert.equal(res.status, 'OK');
    assert.equal(res.recommendations.length, 1);
    assert.equal(res.recommendations[0].doctorId, 'doc-derm-1');
  });

  it('produces deterministic tie-breaks, top-3 + view-more paging, and degrades gracefully if Appointment Service is down', async () => {
    const candidates = ['doc-d', 'doc-b', 'doc-a', 'doc-c'].map((id) => ({
      doctorId: id,
      hospitalId: 'hosp-1',
      hospitalName: 'City Hospital',
      categoryId: 'cat-gm',
      name: `Dr. ${id}`,
      specialization: 'General Medicine',
      experienceYears: 10,
      rating: 4.5,
      reviewCount: 10,
      isGenuineRating: true,
      distanceKm: 5,
      distanceMode: 'city_centre',
      fee: { amount: 20000, currency: 'INR', feeSource: 'hospital' },
    }));

    const downAppointmentClient = {
      async getBatchAvailability() {
        throw new Error('ECONNREFUSED');
      },
    };

    const page1 = await getDoctorRecommendations({
      specializations: ['General Medicine'],
      location: { mode: 'city', city: 'Mumbai' },
      offset: 0,
      limit: 3,
      clients: {
        hospitalClient: makeMockHospitalClient(candidates),
        appointmentClient: downAppointmentClient,
      },
    });

    assert.equal(page1.status, 'OK');
    assert.equal(page1.availabilityDegraded, true);
    assert.equal(page1.totalCandidates, 4);
    assert.equal(page1.hasMore, true);
    assert.deepEqual(
      page1.recommendations.map((r) => r.doctorId),
      ['doc-a', 'doc-b', 'doc-c']
    );

    const page2 = await getDoctorRecommendations({
      specializations: ['General Medicine'],
      location: { mode: 'city', city: 'Mumbai' },
      offset: 3,
      limit: 3,
      clients: {
        hospitalClient: makeMockHospitalClient(candidates),
        appointmentClient: downAppointmentClient,
      },
    });
    assert.equal(page2.hasMore, false);
    assert.deepEqual(
      page2.recommendations.map((r) => r.doctorId),
      ['doc-d']
    );
  });

  it('refresh by location endpoint causes ZERO LLM calls', async () => {
    const origConvFindOne = Conversation.findOne;
    const origMsgFindOne = Message.findOne;
    const origGroqKey = process.env.GROQ_API_KEY;
    delete process.env.GROQ_API_KEY; // Proves LLM is not called (would throw AI_UNAVAILABLE if called)

    const convId = new mongoose.Types.ObjectId();
    Conversation.findOne = () => ({
      lean: async () => ({ _id: convId, userId: 'patient-1', title: 'Guidance' }),
    });
    Message.findOne = () => ({
      sort: () => ({
        lean: async () => ({
          _id: new mongoose.Types.ObjectId(),
          role: 'assistant',
          assessment: {
            urgency: 'ROUTINE_CONSULTATION',
            recommendedSpecializations: ['General Medicine'],
            recommendDoctor: true,
            emergencyWarningDetected: false,
          },
        }),
      }),
    });

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/ai/conversations/${convId}/recommendations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${signToken('patient-1')}`,
        },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, 'LOCATION_NEEDED');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      Conversation.findOne = origConvFindOne;
      Message.findOne = origMsgFindOne;
      if (origGroqKey !== undefined) process.env.GROQ_API_KEY = origGroqKey;
    }
  });
});
