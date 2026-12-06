const express = require('express');
const {
  createReview,
  editReview,
  deleteReview,
  getMyReviews,
  getEligibleReviews,
  getReviewByAppointment,
  dismissReviewPrompt,
} = require('../controllers/patientReviewController');
const {
  reportReview,
  listReviewReports,
  adminHideReview,
  adminRestoreReview,
  adminDismissReport,
} = require('../controllers/moderationController');
const { verifyToken, requireRole } = require('../middleware/auth');
const { reportReviewLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── Admin Moderation Routes (Admin Role Only) ───────────────
router.get('/admin/reports', verifyToken, requireRole('admin'), listReviewReports);
router.post('/admin/:reviewId/hide', verifyToken, requireRole('admin'), adminHideReview);
router.post('/admin/:reviewId/restore', verifyToken, requireRole('admin'), adminRestoreReview);
router.post(
  '/admin/reports/:reportId/dismiss',
  verifyToken,
  requireRole('admin'),
  adminDismissReport
);

// ── Patient Review Management Routes (Patient Role Only) ────
router.get('/me', verifyToken, requireRole('patient'), getMyReviews);
router.get('/eligible', verifyToken, requireRole('patient'), getEligibleReviews);
router.get(
  '/appointment/:appointmentId',
  verifyToken,
  requireRole('patient'),
  getReviewByAppointment
);
router.post(
  '/appointment/:appointmentId/dismiss',
  verifyToken,
  requireRole('patient'),
  dismissReviewPrompt
);

router.post('/', verifyToken, requireRole('patient'), createReview);
router.patch('/:reviewId', verifyToken, requireRole('patient'), editReview);
router.delete('/:reviewId', verifyToken, requireRole('patient'), deleteReview);

// ── Review Reporting (Any Authenticated User, Rate-Limited) ─
router.post('/:reviewId/report', verifyToken, reportReviewLimiter, reportReview);

module.exports = router;
