const express = require('express');
const {
  getHoldInternal,
  confirmPaymentInternal,
} = require('../controllers/appointmentController');
const { verifyInternalService } = require('../middleware/auth');

const router = express.Router();

router.use(verifyInternalService);

router.get('/holds/:holdId', getHoldInternal);
router.post('/confirm-payment', confirmPaymentInternal);

module.exports = router;
