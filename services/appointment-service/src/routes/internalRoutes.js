const express = require('express');
const {
  getHoldInternal,
  confirmPaymentInternal,
  getConsultationContextInternal,
  consultationStartedInternal,
  consultationCompletedInternal,
} = require('../controllers/appointmentController');
const { createInternalNotification } = require('../controllers/notificationController');
const { verifyInternalService } = require('../middleware/auth');

const router = express.Router();

router.use(verifyInternalService);

router.get('/holds/:holdId', getHoldInternal);
router.post('/confirm-payment', confirmPaymentInternal);

router.get('/:appointmentId/consultation-context', getConsultationContextInternal);
router.post('/:appointmentId/consultation-started', consultationStartedInternal);
router.post('/:appointmentId/consultation-completed', consultationCompletedInternal);
router.post('/notifications/create', createInternalNotification);

module.exports = router;
