const express = require('express');
const {
  getHoldInternal,
  confirmPaymentInternal,
  getReviewEligibilityInternal,
  getShareEligibilityInternal,
  listCompletedAppointmentsInternal,
  finalizeAppointmentInternal,
  markReviewSubmittedInternal,
} = require('../controllers/appointmentController');
const { getBatchAvailabilityInternal } = require('../controllers/slotController');
const { verifyInternalService } = require('../middleware/auth');
const notificationService = require('../services/notificationService');

const router = express.Router();

router.use(verifyInternalService);

router.post('/notifications/dispatch', async (req, res, next) => {
  try {
    const {
      recipientId,
      recipientRole = 'patient',
      appointmentId = null,
      type,
      title,
      message,
      actionLabel = null,
      deduplicationKey,
      details = {},
    } = req.body || {};

    const isVerificationNotif = typeof type === 'string' && type.startsWith('DOCTOR_VERIFICATION_');

    if (!recipientId || (!appointmentId && !isVerificationNotif) || !type || !title || !message || !deduplicationKey) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Missing required notification fields.',
      });
    }

    const { notification, isDuplicate } = await notificationService.createOrGetNotification({
      recipientId: String(recipientId),
      recipientRole,
      appointmentId,
      type,
      title,
      message,
      actionLabel,
      deduplicationKey,
      details,
    });

    if (!isDuplicate && notification) {
      await notificationService.deliverNotification(notification);
    }

    return res.status(200).json({
      success: true,
      data: { notification, isDuplicate },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/holds/:holdId', getHoldInternal);
router.post('/confirm-payment', confirmPaymentInternal);
router.post('/availability/batch', getBatchAvailabilityInternal);
router.get('/patients/:patientId/completed', listCompletedAppointmentsInternal);
router.get('/:appointmentId/review-eligibility', getReviewEligibilityInternal);
router.get('/:appointmentId/share-eligibility', getShareEligibilityInternal);
router.post('/:appointmentId/finalize', finalizeAppointmentInternal);
router.post('/:appointmentId/review-submitted', markReviewSubmittedInternal);

module.exports = router;
