const express = require('express');
const {
  getPublicDoctorReviews,
  getPublicDoctorRatingSummary,
  getPublicDoctorProfile,
} = require('../controllers/doctorReviewController');
const { publicReviewLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── Public Doctor Profile & Reviews Routes (Unauthenticated) ──
router.get('/:doctorId/reviews', publicReviewLimiter, getPublicDoctorReviews);
router.get('/:doctorId/rating-summary', publicReviewLimiter, getPublicDoctorRatingSummary);
router.get('/:doctorId', publicReviewLimiter, getPublicDoctorProfile);

module.exports = router;
