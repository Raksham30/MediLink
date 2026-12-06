const express = require('express');
const {
  getHoldInternal,
  confirmPaymentInternal,
  getReviewEligibilityInternal,
  listCompletedAppointmentsInternal,
  finalizeAppointmentInternal,
  markReviewSubmittedInternal,
} = require('../controllers/appointmentController');
const { verifyInternalService } = require('../middleware/auth');

const router = express.Router();

router.use(verifyInternalService);

router.get('/holds/:holdId', getHoldInternal);
router.post('/confirm-payment', confirmPaymentInternal);
router.get('/patients/:patientId/completed', listCompletedAppointmentsInternal);
router.get('/:appointmentId/review-eligibility', getReviewEligibilityInternal);
router.post('/:appointmentId/finalize', finalizeAppointmentInternal);
router.post('/:appointmentId/review-submitted', markReviewSubmittedInternal);

module.exports = router;
