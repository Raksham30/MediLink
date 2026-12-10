const mongoose = require('mongoose');
const DoctorReview = require('../models/DoctorReview');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const ReviewDismissal = require('../models/ReviewDismissal');
const {
  isDismissalActive,
  getDismissCooldownHours,
} = require('../models/ReviewDismissal');
const Hospital = require('../models/Hospital');
const appointmentClient = require('../services/appointmentClient');
const authClient = require('../services/authClient');
const {
  createOrRestoreReview,
  editReviewWithAggregate,
  softDeleteReviewWithAggregate,
} = require('../services/ratingAggregateService');
const { formatPublicRatingSummary } = require('./doctorReviewController');
const {
  validateAndNormalizeFeedback,
  validateRatingInteger,
} = require('../utils/reviewValidation');

function serializePatientReview(review, doctorMeta = null) {
  return {
    id: String(review._id),
    appointmentId: review.appointmentId,
    doctorId: review.doctorId,
    hospitalId: review.hospitalId,
    doctorName: doctorMeta?.doctorName || null,
    specialization: doctorMeta?.specialization || null,
    hospitalName: doctorMeta?.hospitalName || null,
    rating: review.rating,
    feedback: review.feedback || '',
    reviewerDisplayName: review.reviewerSnapshot?.displayName || 'Patient',
    reviewerAvatarUrl: review.reviewerSnapshot?.avatarUrl || '',
    isVerifiedAppointment: Boolean(review.isVerifiedAppointment),
    isCaregiverReview: Boolean(review.isCaregiverReview),
    status: review.status,
    version: review.version || 1,
    publishedAt: review.publishedAt || review.createdAt || null,
    editedAt: review.editedAt || null,
    isEdited: Boolean(review.editedAt),
  };
}

async function buildDoctorMetadataMap(doctorIds) {
  const uniqueIds = Array.from(new Set(doctorIds.filter(Boolean)));
  const map = new Map();
  if (uniqueIds.length === 0) return map;

  const hospitals = await Hospital.find({ 'doctors.doctorId': { $in: uniqueIds } })
    .select('name doctors.doctorId doctors.name doctors.specialization')
    .lean();

  for (const hosp of hospitals) {
    for (const doc of hosp.doctors || []) {
      if (uniqueIds.includes(doc.doctorId) && !map.has(doc.doctorId)) {
        map.set(doc.doctorId, {
          hospitalName: hosp.name || '',
          doctorName: doc.name || '',
          specialization: doc.specialization || '',
          doctorAvatarUrl: '',
        });
      }
    }
  }
  return map;
}

function mapIneligibleStatus(reason) {
  if (reason === 'wrong_owner') return 403;
  if (reason === 'not_found') return 404;
  return 400;
}

function mapIneligibleMessage(reason) {
  const messages = {
    wrong_owner: 'You are not authorized to review this appointment.',
    not_found: 'Appointment not found.',
    upcoming: 'You can only review an appointment after it has been completed.',
    cancelled: 'Cancelled appointments cannot be reviewed.',
    no_show: 'No-show appointments cannot be reviewed.',
    pending_payment: 'Appointments with pending or unconfirmed payments cannot be reviewed.',
    expired_slot_hold: 'Expired slot holds cannot be reviewed.',
    consultation_in_progress: 'Please wait until your consultation is finalized before reviewing.',
  };
  return messages[reason] || 'This appointment is not eligible for review.';
}

/**
 * POST /api/reviews
 */
const createReview = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const { appointmentId, rating, feedback, publicConsent } = req.body || {};

    const cleanAppointmentId =
      typeof appointmentId === 'string' ? appointmentId.trim() : '';
    if (!cleanAppointmentId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'appointmentId is required.',
      });
    }

    if (publicConsent !== true) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Explicit public visibility consent (publicConsent: true) is required.',
      });
    }

    const ratingCheck = validateRatingInteger(rating);
    if (!ratingCheck.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: ratingCheck.message,
      });
    }

    const feedbackCheck = validateAndNormalizeFeedback(feedback);
    if (!feedbackCheck.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: feedbackCheck.message,
      });
    }

    // Check idempotent retry on an existing non-deleted review
    const existing = await DoctorReview.findOne({ appointmentId: cleanAppointmentId }).lean();
    if (existing && existing.status !== 'DELETED') {
      if (existing.patientId !== patientId) {
        return res.status(403).json({
          success: false,
          code: 403,
          message: 'You are not authorized to review this appointment.',
        });
      }

      if (
        existing.status === 'PUBLISHED' &&
        existing.rating === ratingCheck.rating &&
        (existing.feedback || '') === feedbackCheck.feedback
      ) {
        const summary = await DoctorRatingSummary.findOne({
          doctorId: existing.doctorId,
        }).lean();
        return res.status(200).json({
          success: true,
          idempotent: true,
          message: 'Thank you for your feedback! Your review has been published.',
          data: {
            review: serializePatientReview(existing),
            ratingSummary: formatPublicRatingSummary(existing.doctorId, summary),
          },
        });
      }

      return res.status(409).json({
        success: false,
        code: 409,
        message: 'A review already exists for this appointment.',
      });
    }

    // Authoritative eligibility check in Appointment Service
    const eligibility = await appointmentClient.getReviewEligibility(
      cleanAppointmentId,
      patientId
    );
    if (!eligibility || !eligibility.eligible) {
      const reason = eligibility?.reason || 'not_found';
      return res.status(mapIneligibleStatus(reason)).json({
        success: false,
        code: reason.toUpperCase(),
        message: mapIneligibleMessage(reason),
      });
    }

    // Approved public reviewer identity from Auth Service (never trust client body)
    const reviewerSnapshot = await authClient.getPublicReviewerInfo(patientId);

    let result;
    try {
      result = await createOrRestoreReview({
        appointmentId: cleanAppointmentId,
        doctorId: eligibility.doctorId,
        patientId,
        hospitalId: eligibility.hospitalId,
        isCaregiverReview: eligibility.patientType === 'DEPENDENT',
        rating: ratingCheck.rating,
        feedback: feedbackCheck.feedback,
        reviewerSnapshot,
        publicConsentAt: new Date(),
      });
    } catch (err) {
      if (err.statusCode === 409 || err.code === 11000) {
        const concurrent = await DoctorReview.findOne({
          appointmentId: cleanAppointmentId,
        }).lean();
        if (
          concurrent &&
          concurrent.status === 'PUBLISHED' &&
          concurrent.patientId === patientId &&
          concurrent.rating === ratingCheck.rating &&
          (concurrent.feedback || '') === feedbackCheck.feedback
        ) {
          const summary = await DoctorRatingSummary.findOne({
            doctorId: concurrent.doctorId,
          }).lean();
          return res.status(200).json({
            success: true,
            idempotent: true,
            message: 'Thank you for your feedback! Your review has been published.',
            data: {
              review: serializePatientReview(concurrent),
              ratingSummary: formatPublicRatingSummary(concurrent.doctorId, summary),
            },
          });
        }
        return res.status(409).json({
          success: false,
          code: 409,
          message: 'A review already exists for this appointment.',
        });
      }
      throw err;
    }

    // Mark any pending review dismissal/request for this appointment as resolved
    await ReviewDismissal.deleteOne({ patientId, appointmentId: cleanAppointmentId });
    if (typeof appointmentClient.markReviewRequestActioned === 'function') {
      await appointmentClient
        .markReviewRequestActioned(cleanAppointmentId, patientId)
        .catch(() => {});
    }

    return res.status(201).json({
      success: true,
      message: 'Thank you for your feedback! Your review has been published.',
      data: {
        review: serializePatientReview(result.review),
        ratingSummary: formatPublicRatingSummary(eligibility.doctorId, result.summary),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/reviews/:reviewId
 */
const editReview = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const { reviewId } = req.params;

    if (!reviewId || !mongoose.Types.ObjectId.isValid(reviewId)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    const { rating, feedback } = req.body || {};
    if (rating === undefined && feedback === undefined) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Provide rating or feedback to update.',
      });
    }

    let validatedRating;
    if (rating !== undefined) {
      const ratingCheck = validateRatingInteger(rating);
      if (!ratingCheck.valid) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: ratingCheck.message,
        });
      }
      validatedRating = ratingCheck.rating;
    }

    let validatedFeedback;
    if (feedback !== undefined) {
      const feedbackCheck = validateAndNormalizeFeedback(feedback);
      if (!feedbackCheck.valid) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: feedbackCheck.message,
        });
      }
      validatedFeedback = feedbackCheck.feedback;
    }

    const existing = await DoctorReview.findById(reviewId).lean();
    if (!existing || existing.status === 'DELETED') {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Review not found.',
      });
    }

    if (existing.patientId !== patientId) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'You can only edit your own reviews.',
      });
    }

    const { review, summary } = await editReviewWithAggregate({
      reviewId,
      rating: validatedRating,
      feedback: validatedFeedback,
    });

    return res.status(200).json({
      success: true,
      message: 'Review updated successfully.',
      data: {
        review: serializePatientReview(review),
        ratingSummary: summary
          ? formatPublicRatingSummary(review.doctorId, summary)
          : null,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/reviews/:reviewId
 */
const deleteReview = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const { reviewId } = req.params;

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

    if (existing.patientId !== patientId) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'You can only delete your own reviews.',
      });
    }

    const { review, summary } = await softDeleteReviewWithAggregate(reviewId);

    return res.status(200).json({
      success: true,
      message: 'Review deleted successfully.',
      data: {
        reviewId: String(review._id),
        ratingSummary: summary
          ? formatPublicRatingSummary(review.doctorId, summary)
          : formatPublicRatingSummary(review.doctorId, null),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/reviews/me
 */
const getMyReviews = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const filter = { patientId, status: { $ne: 'DELETED' } };

    const [reviews, total] = await Promise.all([
      DoctorReview.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      DoctorReview.countDocuments(filter),
    ]);

    const metaMap = await buildDoctorMetadataMap(reviews.map((r) => r.doctorId));
    const items = reviews.map((r) => serializePatientReview(r, metaMap.get(r.doctorId)));
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return res.status(200).json({
      success: true,
      data: {
        reviews: items,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasMore: page < totalPages,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/reviews/eligible
 * Returns completed, unreviewed, not-in-cooldown appointments (most recent first).
 */
const getEligibleReviews = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const completedData = await appointmentClient.listCompletedAppointments(patientId, {
      page: 1,
      limit: 50,
    });

    const eligibleItems = (completedData?.items || []).filter((item) => item.eligible);
    if (eligibleItems.length === 0) {
      return res.status(200).json({
        success: true,
        data: { eligibleAppointments: [] },
      });
    }

    const apptIds = eligibleItems.map((i) => i.appointmentId);

    const [existingReviews, dismissals, metaMap] = await Promise.all([
      DoctorReview.find({
        patientId,
        appointmentId: { $in: apptIds },
        status: { $ne: 'DELETED' },
      })
        .select('appointmentId')
        .lean(),
      ReviewDismissal.find({
        patientId,
        appointmentId: { $in: apptIds },
      }).lean(),
      buildDoctorMetadataMap(eligibleItems.map((i) => i.doctorId)),
    ]);

    const reviewedSet = new Set(existingReviews.map((r) => r.appointmentId));
    const now = new Date();
    const cooledDownSet = new Set(
      dismissals.filter((d) => isDismissalActive(d, now)).map((d) => d.appointmentId)
    );

    const eligibleAppointments = eligibleItems
      .filter(
        (item) =>
          !reviewedSet.has(item.appointmentId) && !cooledDownSet.has(item.appointmentId)
      )
      .sort((a, b) => {
        const ta = new Date(a.completedAt || a.appointmentDate || 0).getTime();
        const tb = new Date(b.completedAt || b.appointmentDate || 0).getTime();
        return tb - ta;
      })
      .map((item) => {
        const meta = metaMap.get(item.doctorId) || {};
        return {
          appointmentId: item.appointmentId,
          doctorId: item.doctorId,
          hospitalId: item.hospitalId,
          doctorName: meta.doctorName || 'Doctor',
          specialization: meta.specialization || 'Consultation',
          hospitalName: meta.hospitalName || 'Hospital',
          doctorAvatarUrl: meta.doctorAvatarUrl || '',
          consultationDate: item.completedAt || item.appointmentDate || null,
          appointmentDate: item.appointmentDate || null,
        };
      });

    return res.status(200).json({
      success: true,
      data: { eligibleAppointments },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/reviews/appointment/:appointmentId
 */
const getReviewByAppointment = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const { appointmentId } = req.params;

    const eligibility = await appointmentClient.getReviewEligibility(
      appointmentId,
      patientId
    );

    if (eligibility && !eligibility.eligible) {
      if (eligibility.reason === 'wrong_owner') {
        return res.status(403).json({
          success: false,
          code: 'WRONG_OWNER',
          message: mapIneligibleMessage('wrong_owner'),
        });
      }
      if (eligibility.reason === 'not_found') {
        return res.status(404).json({
          success: false,
          code: 'NOT_FOUND',
          message: mapIneligibleMessage('not_found'),
        });
      }
    }

    const review = await DoctorReview.findOne({
      appointmentId,
      patientId,
      status: { $ne: 'DELETED' },
    }).lean();

    return res.status(200).json({
      success: true,
      data: {
        review: review ? serializePatientReview(review) : null,
        eligibility,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/reviews/appointment/:appointmentId/dismiss
 */
const dismissReviewPrompt = async (req, res, next) => {
  try {
    const patientId = req.user.userId;
    const { appointmentId } = req.params;

    const eligibility = await appointmentClient.getReviewEligibility(
      appointmentId,
      patientId
    );

    if (!eligibility || !eligibility.eligible) {
      const reason = eligibility?.reason || 'not_found';
      return res.status(mapIneligibleStatus(reason)).json({
        success: false,
        code: reason.toUpperCase(),
        message: mapIneligibleMessage(reason),
      });
    }

    const now = new Date();
    const dismissal = await ReviewDismissal.findOneAndUpdate(
      { patientId, appointmentId },
      { $set: { patientId, appointmentId, dismissedAt: now } },
      { new: true, upsert: true }
    ).lean();

    return res.status(200).json({
      success: true,
      message: 'Review prompt dismissed.',
      data: {
        appointmentId,
        dismissedAt: dismissal.dismissedAt,
        cooldownHours: getDismissCooldownHours(),
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createReview,
  editReview,
  deleteReview,
  getMyReviews,
  getEligibleReviews,
  getReviewByAppointment,
  dismissReviewPrompt,
  serializePatientReview,
};
