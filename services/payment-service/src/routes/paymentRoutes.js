const express = require('express');
const {
  createOrder,
  verifyPayment,
  getPaymentByHold,
  getPatientPaymentHistory,
  getAdminTransactions,
  adminTriggerRefund,
} = require('../controllers/paymentController');
const { authenticate, requireRole } = require('../middleware/auth');
const { paymentLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// Patient payment workflow routes
router.post('/order', authenticate, requireRole('patient'), paymentLimiter, createOrder);
router.post('/verify', authenticate, requireRole('patient'), paymentLimiter, verifyPayment);
router.get('/hold/:holdId', authenticate, requireRole('patient'), getPaymentByHold);
router.get('/history', authenticate, requireRole('patient'), getPatientPaymentHistory);

// Admin reporting & controlled refund routes
router.get('/admin/transactions', authenticate, requireRole('admin'), getAdminTransactions);
router.post(
  '/admin/:paymentId/refund',
  authenticate,
  requireRole('admin'),
  paymentLimiter,
  adminTriggerRefund
);

module.exports = router;
