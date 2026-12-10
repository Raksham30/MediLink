const crypto = require('crypto');
const express = require('express');
const Payment = require('../models/Payment');
const paymentService = require('../services/paymentService');

const getInternalSecret = () =>
  process.env.INTERNAL_SERVICE_SECRET ||
  process.env.INTERNAL_API_KEY ||
  'medilink_internal_secret_key_2026';

const verifyInternalService = (req, res, next) => {
  const provided = req.headers['x-internal-secret'];
  const expected = getInternalSecret();
  if (!provided || typeof provided !== 'string') {
    return res.status(401).json({
      success: false,
      code: 401,
      message: 'Unauthorized internal service call.',
    });
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({
      success: false,
      code: 403,
      message: 'Forbidden internal service call.',
    });
  }
  return next();
};

const router = express.Router();
router.use(verifyInternalService);

router.post('/refund-by-appointment', async (req, res, next) => {
  try {
    const { appointmentId, reason } = req.body || {};
    if (!appointmentId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'appointmentId is required.',
      });
    }

    const payment = await Payment.findOne({
      appointmentId: String(appointmentId),
      status: { $in: ['captured', 'refund_pending'] },
    }).sort({ createdAt: -1 });

    if (!payment) {
      return res.status(200).json({
        success: true,
        refunded: false,
        reason: 'no_captured_payment',
      });
    }

    const updated = await paymentService.initiateRefundForPayment(
      payment._id,
      reason || 'Appointment cancelled'
    );

    return res.status(200).json({
      success: true,
      refunded: true,
      data: paymentService.sanitizePayment(updated),
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
