const express = require('express');
const {
  searchPublicDoctors,
  getMyDoctorReviews,
  getPublicDoctorReviews,
  getPublicDoctorRatingSummary,
  getPublicDoctorProfile,
} = require('../controllers/doctorReviewController');
const { verifyToken, requireRole } = require('../middleware/auth');
const { publicReviewLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── Authenticated Doctor Dashboard Reviews Route (JWT-resolved) ──
router.get('/me/reviews', verifyToken, requireRole('doctor'), getMyDoctorReviews);

// ── Public Doctor Profile & Reviews Routes (Unauthenticated) ──
router.get('/', publicReviewLimiter, searchPublicDoctors);
router.get('/:doctorId/reviews', publicReviewLimiter, getPublicDoctorReviews);
router.get('/:doctorId/rating-summary', publicReviewLimiter, getPublicDoctorRatingSummary);
router.get('/:doctorId', publicReviewLimiter, getPublicDoctorProfile);

module.exports = router;
