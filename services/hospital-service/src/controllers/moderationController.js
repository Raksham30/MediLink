const mongoose = require('mongoose');
const DoctorReview = require('../models/DoctorReview');
const ReviewReport = require('../models/ReviewReport');
const { MODERATION_REASONS } = require('../models/ReviewReport');
const ReviewModerationLog = require('../models/ReviewModerationLog');
const {
  hideReviewWithAggregate,
  restoreHiddenReviewWithAggregate,
} = require('../services/ratingAggregateService');
const { formatPublicRatingSummary } = require('./doctorReviewController');

/**
 * POST /api/reviews/:reviewId/report
 * Authenticated users (patient, doctor, admin) can report an inappropriate review once.
 */
const reportReview = async (req, res, next) => {
  try {
    const reporterId = req.user.userId;
    const reporterRole = req.user.role;
    const { reviewId } = req.params;
    const { reason, note } = req.body || {};

    if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    const cleanReason = typeof reason === 'string' ? reason.trim().toLowerCase() : '';
    if (!MODERATION_REASONS.includes(cleanReason)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: `Invalid report reason. Must be one of: ${MODERATION_REASONS.join(', ')}.`,
      });
    }

    const cleanNote = typeof note === 'string' ? note.replace(/\s+/g, ' ').trim() : '';
    if (cleanNote.length > 500) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Report note cannot exceed 500 characters.',
      });
    }

    const review = await DoctorReview.findById(reviewId).select('_id status').lean();
    if (!review || review.status === 'DELETED') {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    let report;
    try {
      report = await ReviewReport.create({
        reviewId: review._id,
        reporterId,
        reporterRole,
        reason: cleanReason,
        note: cleanNote,
      });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'You have already reported this review.',
        });
      }
      throw err;
    }

    return res.status(201).json({
      success: true,
      message: 'Review reported for moderation.',
      data: {
        id: String(report._id),
        reviewId: String(report.reviewId),
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/reviews/admin/reports
 * Admin-only: lists review reports with pagination.
 */
const listReviewReports = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const rawStatus =
      typeof req.query.status === 'string'
        ? req.query.status.trim().toUpperCase()
        : 'OPEN';

    const filter = rawStatus === 'ALL' ? {} : { status: rawStatus };

    const [reports, total] = await Promise.all([
      ReviewReport.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ReviewReport.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        reports: reports.map((r) => ({
          id: String(r._id),
          reviewId: String(r.reviewId),
          reporterRole: r.reporterRole,
          reason: r.reason,
          note: r.note,
          status: r.status,
          resolvedBy: r.resolvedBy,
          resolvedAt: r.resolvedAt,
          createdAt: r.createdAt,
        })),
        pagination: {
          page,
          limit,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/reviews/admin/:reviewId/hide
 * Admin-only: hides a PUBLISHED review for a valid moderation reason,
 * updates the doctor rating aggregate, resolves open reports, and logs audit entry.
 */
const adminHideReview = async (req, res, next) => {
  try {
    const actorId = req.user.userId;
    const { reviewId } = req.params;
    const { reason } = req.body || {};

    if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    const cleanReason = typeof reason === 'string' ? reason.trim().toLowerCase() : '';
    if (!MODERATION_REASONS.includes(cleanReason)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: `A valid moderation reason is required (${MODERATION_REASONS.join(', ')}). Negative feedback alone cannot be hidden.`,
      });
    }

    const existing = await DoctorReview.findById(reviewId).lean();
    if (!existing || existing.status === 'DELETED') {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    const previousStatus = existing.status;
    if (previousStatus === 'HIDDEN') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'Review is already hidden.',
      });
    }

    const { review, summary } = await hideReviewWithAggregate(reviewId, {
      hiddenBy: actorId,
      hiddenReason: cleanReason,
    });

    const now = new Date();
    await ReviewReport.updateMany(
      { reviewId: review._id, status: 'OPEN' },
      { $set: { status: 'RESOLVED', resolvedBy: actorId, resolvedAt: now } }
    );

    const logEntry = await ReviewModerationLog.create({
      reviewId: review._id,
      action: 'HIDE_REVIEW',
      actorId,
      reason: cleanReason,
      previousStatus,
      nextStatus: 'HIDDEN',
      timestamp: now,
    });

    return res.status(200).json({
      success: true,
      message: 'Review hidden and removed from public listings.',
      data: {
        reviewId: String(review._id),
        status: review.status,
        ratingSummary: formatPublicRatingSummary(review.doctorId, summary),
        auditLogId: String(logEntry._id),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/reviews/admin/:reviewId/restore
 * Admin-only: restores a HIDDEN review back to PUBLISHED, updates aggregate, and logs audit entry.
 */
const adminRestoreReview = async (req, res, next) => {
  try {
    const actorId = req.user.userId;
    const { reviewId } = req.params;
    const { reason = '' } = req.body || {};

    if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    const existing = await DoctorReview.findById(reviewId).lean();
    if (!existing || existing.status === 'DELETED') {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    const previousStatus = existing.status;
    if (previousStatus !== 'HIDDEN') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'Only hidden reviews can be restored.',
      });
    }

    const { review, summary } = await restoreHiddenReviewWithAggregate(reviewId);

    const logEntry = await ReviewModerationLog.create({
      reviewId: review._id,
      action: 'RESTORE_REVIEW',
      actorId,
      reason: typeof reason === 'string' ? reason.trim() : '',
      previousStatus,
      nextStatus: 'PUBLISHED',
      timestamp: new Date(),
    });

    return res.status(200).json({
      success: true,
      message: 'Review restored to public listings.',
      data: {
        reviewId: String(review._id),
        status: review.status,
        ratingSummary: formatPublicRatingSummary(review.doctorId, summary),
        auditLogId: String(logEntry._id),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/reviews/admin/reports/:reportId/dismiss
 * Admin-only: dismisses an OPEN report without hiding the review, and logs audit entry.
 */
const adminDismissReport = async (req, res, next) => {
  try {
    const actorId = req.user.userId;
    const { reportId } = req.params;
    const { reason = '' } = req.body || {};

    if (!reportId || !mongoose.Types.ObjectId.isValid(reportId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    const report = await ReviewReport.findById(reportId);
    if (!report) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Report not found.',
      });
    }

    if (report.status !== 'OPEN') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: `Report is already ${report.status}.`,
      });
    }

    const previousStatus = report.status;
    const now = new Date();
    report.status = 'DISMISSED';
    report.resolvedBy = actorId;
    report.resolvedAt = now;
    await report.save();

    const logEntry = await ReviewModerationLog.create({
      reviewId: report.reviewId,
      reportId: report._id,
      action: 'DISMISS_REPORT',
      actorId,
      reason: typeof reason === 'string' ? reason.trim() : '',
      previousStatus,
      nextStatus: 'DISMISSED',
      timestamp: now,
    });

    return res.status(200).json({
      success: true,
      message: 'Report dismissed.',
      data: {
        reportId: String(report._id),
        status: report.status,
        auditLogId: String(logEntry._id),
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  reportReview,
  listReviewReports,
  adminHideReview,
  adminRestoreReview,
  adminDismissReport,
};
