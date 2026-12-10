const mongoose = require('mongoose');
const Payment = require('../models/Payment');
const paymentService = require('../services/paymentService');
const hospitalClient = require('../services/hospitalClient');
const { AppError } = require('../middleware/errorHandler');

/**
 * POST /api/payments/order
 * Authenticated patient endpoint to create or reuse a Razorpay order for an active slot hold.
 */
const createOrder = async (req, res, next) => {
  try {
    const { holdId } = req.body || {};
    const patientId = req.user.userId;

    const result = await paymentService.createOrReuseOrder({
      holdId,
      patientId,
    });

    res.status(200).json({
      success: true,
      paymentId: result.payment.paymentId,
      razorpayOrderId: result.razorpayOrderId,
      razorpayKeyId: result.razorpayKeyId,
      amount: result.amount,
      currency: result.currency,
      feeSource: result.payment.feeSource,
      expiresAt: result.expiresAt,
      reused: result.reused,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/payments/verify
 * Authenticated patient endpoint to verify Razorpay Checkout signature,
 * confirm capture status with Razorpay API, and trigger idempotent booking confirmation.
 */
const verifyPayment = async (req, res, next) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    const patientId = req.user.userId;

    const result = await paymentService.verifyAndFinalizePayment({
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
      patientId,
    });

    res.status(result.httpStatus).json({
      success: result.httpStatus < 400,
      message: result.message,
      data: {
        payment: result.payment,
        appointment: result.appointment,
        alreadyConfirmed: Boolean(result.alreadyConfirmed),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/payments/hold/:holdId
 * Returns the latest payment record for a hold owned by the authenticated patient.
 * Supports safe page refresh and pending-payment reconciliation during checkout.
 */
const getPaymentByHold = async (req, res, next) => {
  try {
    const { holdId } = req.params;
    const patientId = req.user.userId;

    const payment = await Payment.findOne({ holdId: String(holdId) }).sort({ createdAt: -1 });
    if (!payment) {
      return res.status(200).json({
        success: true,
        data: null,
      });
    }

    if (String(payment.patientId) !== String(patientId)) {
      return next(new AppError('Forbidden: You are not authorized to view this payment.', 403));
    }

    res.status(200).json({
      success: true,
      data: paymentService.sanitizePayment(payment),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/payments/history
 * Patient-facing transaction history (strictly scoped to req.user.userId).
 */
const getPatientPaymentHistory = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const filter = { patientId: String(patientId) };
    if (req.query.status) {
      filter.status = String(req.query.status);
    }

    const [payments, total] = await Promise.all([
      Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Payment.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      count: payments.length,
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
      data: payments.map(paymentService.sanitizePayment),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/payments/admin/transactions
 * Admin-only listing and summary of hospital-specific payment transactions.
 */
const getAdminTransactions = async (req, res, next) => {
  try {
    const adminId = req.user.userId;
    const { hospitalId, status, bookingStatus, settlementStatus, fromDate, toDate } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    // Scope strictly to hospitals owned by this admin
    const ownedHospitals = await hospitalClient.getHospitalsByAdmin(adminId);
    const ownedHospitalIds = ownedHospitals.map((h) => String(h._id));

    if (ownedHospitalIds.length === 0) {
      return res.status(200).json({
        success: true,
        count: 0,
        total: 0,
        page,
        pages: 1,
        summary: {
          totalTransactions: 0,
          capturedCount: 0,
          totalCapturedAmount: 0,
          totalUnsettledAmount: 0,
          totalRefundedAmount: 0,
          byHospital: [],
        },
        data: [],
      });
    }

    const filter = {};
    if (hospitalId) {
      if (!ownedHospitalIds.includes(String(hospitalId))) {
        return next(
          new AppError('Forbidden: You are not authorized to view transactions for this hospital.', 403)
        );
      }
      filter.hospitalId = String(hospitalId);
    } else {
      filter.hospitalId = { $in: ownedHospitalIds };
    }

    if (status) filter.status = String(status);
    if (bookingStatus) filter.bookingStatus = String(bookingStatus);
    if (settlementStatus) filter.settlementStatus = String(settlementStatus);

    if (fromDate || toDate) {
      filter.createdAt = {};
      if (fromDate) filter.createdAt.$gte = new Date(fromDate);
      if (toDate) filter.createdAt.$lte = new Date(toDate);
    }

    const [payments, total, summaryAgg, hospitalAgg] = await Promise.all([
      Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Payment.countDocuments(filter),
      Payment.aggregate([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalTransactions: { $sum: 1 },
            capturedCount: {
              $sum: {
                $cond: [
                  { $in: ['$status', ['captured', 'refund_pending', 'partially_refunded', 'refunded']] },
                  1,
                  0,
                ],
              },
            },
            totalCapturedAmount: {
              $sum: {
                $cond: [
                  { $in: ['$status', ['captured', 'refund_pending', 'partially_refunded']] },
                  '$capturedAmount',
                  0,
                ],
              },
            },
            totalUnsettledAmount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'captured'] },
                      { $eq: ['$settlementStatus', 'unsettled'] },
                    ],
                  },
                  '$capturedAmount',
                  0,
                ],
              },
            },
            totalRefundedAmount: { $sum: '$refundAmount' },
          },
        },
      ]),
      Payment.aggregate([
        { $match: filter },
        {
          $group: {
            _id: '$hospitalId',
            hospitalName: { $first: '$hospitalName' },
            transactionCount: { $sum: 1 },
            capturedAmount: {
              $sum: {
                $cond: [{ $eq: ['$status', 'captured'] }, '$capturedAmount', 0],
              },
            },
            unsettledAmount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'captured'] },
                      { $eq: ['$settlementStatus', 'unsettled'] },
                    ],
                  },
                  '$capturedAmount',
                  0,
                ],
              },
            },
            refundedAmount: { $sum: '$refundAmount' },
          },
        },
        { $sort: { capturedAmount: -1 } },
      ]),
    ]);

    const summary = summaryAgg[0] || {
      totalTransactions: 0,
      capturedCount: 0,
      totalCapturedAmount: 0,
      totalUnsettledAmount: 0,
      totalRefundedAmount: 0,
    };
    delete summary._id;

    res.status(200).json({
      success: true,
      count: payments.length,
      total,
      page,
      pages: Math.ceil(total / limit) || 1,
      summary: {
        ...summary,
        byHospital: hospitalAgg.map((h) => ({
          hospitalId: h._id,
          hospitalName: h.hospitalName,
          transactionCount: h.transactionCount,
          capturedAmount: h.capturedAmount,
          unsettledAmount: h.unsettledAmount,
          refundedAmount: h.refundedAmount,
        })),
      },
      data: payments.map(paymentService.sanitizePayment),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/payments/admin/:paymentId/refund
 * Restricted admin-only endpoint to initiate or retry a refund for a captured payment
 * belonging to an admin's hospital (specifically where appointment confirmation is impossible).
 */
const adminTriggerRefund = async (req, res, next) => {
  try {
    const { paymentId } = req.params;
    const { reason } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return next(new AppError('Invalid payment ID format.', 400));
    }

    const payment = await Payment.findById(paymentId);
    if (!payment) {
      return next(new AppError('Payment record not found.', 404));
    }

    const ownedHospitals = await hospitalClient.getHospitalsByAdmin(req.user.userId);
    const ownedIds = new Set(ownedHospitals.map((h) => String(h._id)));
    if (!ownedIds.has(String(payment.hospitalId))) {
      return next(new AppError('Forbidden: You do not own this hospital.', 403));
    }

    if (payment.status !== 'captured' && payment.status !== 'refund_pending') {
      return next(
        new AppError(`Cannot refund payment in status "${payment.status}".`, 400)
      );
    }

    const updated = await paymentService.initiateRefundForPayment(
      payment,
      reason || 'Admin initiated refund for unconfirmed/failed booking'
    );

    res.status(200).json({
      success: true,
      message: 'Refund processed or queued.',
      data: paymentService.sanitizePayment(updated),
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createOrder,
  verifyPayment,
  getPaymentByHold,
  getPatientPaymentHistory,
  getAdminTransactions,
  adminTriggerRefund,
};
