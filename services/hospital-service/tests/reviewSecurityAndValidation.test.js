const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const {
  validateAndNormalizeFeedback,
  validateRatingInteger,
} = require('../src/utils/reviewValidation');
const { serializePublicReview } = require('../src/controllers/doctorReviewController');
const { createReview } = require('../src/controllers/patientReviewController');
const DoctorReview = require('../src/models/DoctorReview');
const appointmentClient = require('../src/services/appointmentClient');
const authClient = require('../src/services/authClient');
const ratingAggregateService = require('../src/services/ratingAggregateService');

describe('Review Security, Validation, and Privacy Audit', () => {
  const origFindOne = DoctorReview.findOne;
  const origGetEligibility = appointmentClient.getReviewEligibility;
  const origGetReviewer = authClient.getPublicReviewerProfile;

  afterEach(() => {
    DoctorReview.findOne = origFindOne;
    appointmentClient.getReviewEligibility = origGetEligibility;
    authClient.getPublicReviewerProfile = origGetReviewer;
  });

  it('rejects XSS payloads, script URIs, HTML tags, and external links', () => {
    const xssPayloads = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      'Great doctor <svg onload=alert(1)>',
      'Click javascript:alert(1)',
      'Visit https://phishing.example.com',
      'Check www.spam-site.com',
      'data:text/html,<script>alert(1)</script>',
    ];

    for (const payload of xssPayloads) {
      const res = validateAndNormalizeFeedback(payload);
      assert.equal(res.valid, false, `Expected rejection for payload: ${payload}`);
    }
  });

  it('rejects oversized feedback (>1000 chars) and invalid ratings', () => {
    const tooLong = 'x'.repeat(1001);
    assert.equal(validateAndNormalizeFeedback(tooLong).valid, false);
    assert.equal(validateAndNormalizeFeedback('x'.repeat(1000)).valid, true);

    for (const badRating of [0, 6, -1, 4.5, '5', null, undefined, NaN]) {
      assert.equal(
        validateRatingInteger(badRating).valid,
        false,
        `Expected rating ${String(badRating)} to be rejected`
      );
    }
    for (const goodRating of [1, 2, 3, 4, 5]) {
      assert.equal(validateRatingInteger(goodRating).valid, true);
    }
  });

  it('serializePublicReview strips all private patient, appointment, hospital, and moderation fields', () => {
    const serialized = serializePublicReview({
      _id: 'rev-123',
      rating: 5,
      feedback: 'Excellent consultation',
      reviewerSnapshot: { displayName: 'Priya S.', avatarUrl: '' },
      isVerifiedAppointment: true,
      publishedAt: '2026-12-01T10:00:00Z',
      editedAt: null,
      patientId: 'pat-secret',
      appointmentId: 'appt-secret',
      hospitalId: 'hosp-secret',
      email: 'priya@example.com',
      phone: '+919999999999',
      dob: '1990-01-01',
      paymentId: 'pay_123',
      moderationReason: 'internal',
    });

    assert.deepEqual(Object.keys(serialized).sort(), [
      'editedAt',
      'feedback',
      'id',
      'isEdited',
      'isVerifiedAppointment',
      'publishedAt',
      'rating',
      'reviewerAvatarUrl',
      'reviewerDisplayName',
    ]);
    assert.equal(serialized.patientId, undefined);
    assert.equal(serialized.appointmentId, undefined);
    assert.equal(serialized.hospitalId, undefined);
    assert.equal(serialized.email, undefined);
    assert.equal(serialized.phone, undefined);
    assert.equal(serialized.dob, undefined);
    assert.equal(serialized.paymentId, undefined);
  });

  it('createReview ignores tampered doctorId and patientId in request body', async () => {
    let capturedEligibilityArgs = null;
    DoctorReview.findOne = () => ({ lean: async () => null });
    appointmentClient.getReviewEligibility = async (appointmentId, patientId) => {
      capturedEligibilityArgs = { appointmentId, patientId };
      // Return wrong_owner to verify req.user.userId was used, not tampered body.patientId
      return { eligible: false, reason: 'wrong_owner' };
    };

    const req = {
      user: { userId: 'real-patient-jwt', role: 'patient' },
      body: {
        appointmentId: 'appt-1',
        patientId: 'spoofed-patient-id',
        doctorId: 'spoofed-doctor-id',
        rating: 5,
        feedback: 'Good',
        publicConsent: true,
      },
    };

    let statusCode = null;
    let body = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    };

    await createReview(req, res, (err) => {
      throw err;
    });

    assert.equal(capturedEligibilityArgs.patientId, 'real-patient-jwt');
    assert.equal(statusCode, 403);
    assert.equal(body.success, false);
  });
});
