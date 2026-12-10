const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const JWT_SECRET =
  process.env.JWT_SECRET ||
  '2f1333fc37d33ff51cf59babf1288816e66eb0a85dba6fdf70ff50e5dfb31cd7ade5ebe89440b17dc7bf2bb40c63a1e1e40d155a898edeb7cb3ad9339e77220f';

const { verifyToken, requireRole } = require('../src/middleware/auth');
const DoctorReview = require('../src/models/DoctorReview');
const DoctorRatingSummary = require('../src/models/DoctorRatingSummary');
const { getMyDoctorReviews } = require('../src/controllers/doctorReviewController');

const createToken = (userId, role) =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: '1h' });

function runMiddleware(middlewares, req) {
  return new Promise((resolve) => {
    let statusCode = 200;
    let jsonBody = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        jsonBody = body;
        resolve({ ended: true, status: statusCode, body: jsonBody });
        return this;
      },
    };

    let idx = 0;
    const next = (err) => {
      if (err) {
        resolve({ ended: true, error: err });
        return;
      }
      const mw = middlewares[idx++];
      if (!mw) {
        resolve({ ended: false, req });
        return;
      }
      mw(req, res, next);
    };
    next();
  });
}

describe('Doctor Dashboard Reviews (JWT-scoped & read-only)', () => {
  const origSummaryFindOne = DoctorRatingSummary.findOne;
  const origReviewFind = DoctorReview.find;
  const origReviewCount = DoctorReview.countDocuments;

  afterEach(() => {
    DoctorRatingSummary.findOne = origSummaryFindOne;
    DoctorReview.find = origReviewFind;
    DoctorReview.countDocuments = origReviewCount;
  });

  it('doctor-only auth middleware rejects unauthenticated (401) and non-doctor roles (403)', async () => {
    const doctorOnly = [verifyToken, requireRole('doctor')];

    const unauth = await runMiddleware(doctorOnly, { headers: {} });
    assert.equal(unauth.ended, true);
    assert.equal(unauth.status, 401);

    const patientToken = createToken('pat-1', 'patient');
    const patientAttempt = await runMiddleware(doctorOnly, {
      headers: { authorization: `Bearer ${patientToken}` },
    });
    assert.equal(patientAttempt.ended, true);
    assert.equal(patientAttempt.status, 403);

    const doctorToken = createToken('doc-1', 'doctor');
    const doctorAllowed = await runMiddleware(doctorOnly, {
      headers: { authorization: `Bearer ${doctorToken}` },
    });
    assert.equal(doctorAllowed.ended, false);
    assert.equal(doctorAllowed.req.user.userId, 'doc-1');
  });

  it('patient-only review submission middleware rejects doctor accounts with 403', async () => {
    const patientOnly = [verifyToken, requireRole('patient')];
    const doctorToken = createToken('doc-1', 'doctor');

    const doctorSubmitAttempt = await runMiddleware(patientOnly, {
      headers: { authorization: `Bearer ${doctorToken}` },
    });
    assert.equal(doctorSubmitAttempt.ended, true);
    assert.equal(doctorSubmitAttempt.status, 403);
  });

  it('getMyDoctorReviews resolves doctorId strictly from JWT, ignores client params, and leaks no private fields', async () => {
    let queriedSummaryDoctorId = null;
    let queriedReviewFilter = null;

    DoctorRatingSummary.findOne = (filter) => {
      queriedSummaryDoctorId = filter.doctorId;
      return {
        lean: async () => ({
          doctorId: 'doc-jwt-99',
          totalReviews: 2,
          averageRating: 4.5,
          ratingDistribution: { 5: 1, 4: 1, 3: 0, 2: 0, 1: 0 },
        }),
      };
    };

    DoctorReview.find = (filter) => {
      queriedReviewFilter = filter;
      return {
        select() {
          return {
            sort() {
              return {
                skip() {
                  return {
                    limit() {
                      return {
                        lean: async () => [
                          {
                            _id: 'rev-1',
                            rating: 5,
                            feedback: 'Very attentive.',
                            reviewerSnapshot: { displayName: 'Aarav M.', avatarUrl: '' },
                            isVerifiedAppointment: true,
                            publishedAt: '2026-12-01T10:00:00Z',
                            patientId: 'secret-patient-id',
                            appointmentId: 'secret-appt-id',
                            hospitalId: 'secret-hosp-id',
                          },
                        ],
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    };

    DoctorReview.countDocuments = async () => 2;

    const req = {
      user: { userId: 'doc-jwt-99', role: 'doctor' },
      // Client attempts to spoof another doctorId via query/params
      query: { doctorId: 'doc-other-1', page: '1', limit: '10', sort: 'recent' },
      params: { doctorId: 'doc-other-2' },
    };

    let statusCode = null;
    let jsonBody = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        jsonBody = body;
        return this;
      },
    };

    await getMyDoctorReviews(req, res, (err) => {
      throw err;
    });

    assert.equal(statusCode, 200);
    assert.equal(queriedSummaryDoctorId, 'doc-jwt-99');
    assert.equal(queriedReviewFilter.doctorId, 'doc-jwt-99');
    assert.equal(queriedReviewFilter.status, 'PUBLISHED');

    assert.equal(jsonBody.data.ratingSummary.averageRating, 4.5);
    assert.equal(jsonBody.data.ratingSummary.totalReviews, 2);
    assert.equal(jsonBody.data.reviews.length, 1);

    const rev = jsonBody.data.reviews[0];
    assert.equal(rev.reviewerDisplayName, 'Aarav M.');
    assert.equal(rev.patientId, undefined);
    assert.equal(rev.appointmentId, undefined);
    assert.equal(rev.hospitalId, undefined);
  });
});
