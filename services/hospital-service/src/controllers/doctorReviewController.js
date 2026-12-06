const DoctorReview = require('../models/DoctorReview');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const Hospital = require('../models/Hospital');
const { resolveConsultationFee } = require('../utils/pricing');

const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 10;
const ALLOWED_SORTS = new Set(['recent', 'highest', 'lowest']);

/**
 * Explicit allow-list serializer for public review responses.
 * Never exposes patientId, appointmentId, hospitalId, moderation fields, or private data.
 */
function serializePublicReview(review) {
  return {
    id: String(review._id),
    rating: review.rating,
    feedback: typeof review.feedback === 'string' ? review.feedback : '',
    reviewerDisplayName: review.reviewerSnapshot?.displayName || 'Patient',
    reviewerAvatarUrl: review.reviewerSnapshot?.avatarUrl || '',
    isVerifiedAppointment: Boolean(review.isVerifiedAppointment),
    publishedAt: review.publishedAt || review.createdAt || null,
    editedAt: review.editedAt || null,
    isEdited: Boolean(review.editedAt),
  };
}

function formatPublicRatingSummary(doctorId, summary) {
  const totalReviews = summary?.totalReviews || 0;
  const hasReviews = totalReviews > 0;
  const rawAverage =
    hasReviews && typeof summary.averageRating === 'number'
      ? summary.averageRating
      : hasReviews && typeof summary.ratingSum === 'number'
      ? summary.ratingSum / totalReviews
      : null;

  const averageRating =
    rawAverage !== null ? Math.round(rawAverage * 10) / 10 : null;

  const rawDist = summary?.ratingDistribution || {};
  const ratingDistribution = {};
  for (const star of [5, 4, 3, 2, 1]) {
    const count = Number(rawDist[star] || 0);
    const percentage = hasReviews
      ? Math.round((count / totalReviews) * 1000) / 10
      : 0;
    ratingDistribution[star] = { count, percentage };
  }

  return {
    doctorId,
    averageRating,
    totalReviews,
    hasReviews,
    ratingDistribution,
  };
}

function parsePositiveInt(raw) {
  if (raw === undefined || raw === null || raw === '') return { provided: false };
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return { provided: true, valid: false };
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < 1) return { provided: true, valid: false };
  return { provided: true, valid: true, value: num };
}

/**
 * GET /api/doctors/:doctorId/reviews
 * Public, unauthenticated endpoint returning paginated PUBLISHED reviews.
 */
const getPublicDoctorReviews = async (req, res, next) => {
  try {
    const doctorId =
      typeof req.params.doctorId === 'string' ? req.params.doctorId.trim() : '';

    if (!doctorId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Doctor ID is required.',
      });
    }

    const pageParsed = parsePositiveInt(req.query.page);
    if (pageParsed.provided && !pageParsed.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid page parameter. Must be a positive integer.',
      });
    }
    const page = pageParsed.provided ? pageParsed.value : 1;

    const limitParsed = parsePositiveInt(req.query.limit);
    if (limitParsed.provided && !limitParsed.valid) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid limit parameter. Must be a positive integer.',
      });
    }
    const limit = limitParsed.provided
      ? Math.min(MAX_LIMIT, limitParsed.value)
      : DEFAULT_LIMIT;

    let ratingFilter = null;
    if (req.query.rating !== undefined && req.query.rating !== '') {
      const ratingParsed = parsePositiveInt(req.query.rating);
      if (!ratingParsed.valid || ratingParsed.value < 1 || ratingParsed.value > 5) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Invalid rating filter. Must be an integer between 1 and 5.',
        });
      }
      ratingFilter = ratingParsed.value;
    }

    const rawSort =
      req.query.sort !== undefined && req.query.sort !== ''
        ? String(req.query.sort).trim().toLowerCase()
        : 'recent';

    if (!ALLOWED_SORTS.has(rawSort)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid sort parameter. Must be one of: recent, highest, lowest.',
      });
    }

    const filter = { doctorId, status: 'PUBLISHED' };
    if (ratingFilter !== null) {
      filter.rating = ratingFilter;
    }

    let sortSpec;
    if (rawSort === 'highest') {
      sortSpec = { rating: -1, publishedAt: -1, createdAt: -1, _id: -1 };
    } else if (rawSort === 'lowest') {
      sortSpec = { rating: 1, publishedAt: -1, createdAt: -1, _id: -1 };
    } else {
      sortSpec = { publishedAt: -1, createdAt: -1, _id: -1 };
    }

    const skip = (page - 1) * limit;

    const [reviews, total] = await Promise.all([
      DoctorReview.find(filter)
        .select(
          '_id rating feedback reviewerSnapshot isVerifiedAppointment publishedAt createdAt editedAt'
        )
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      DoctorReview.countDocuments(filter),
    ]);

    const serialized = reviews.map(serializePublicReview);
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return res.status(200).json({
      success: true,
      data: {
        reviews: serialized,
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
 * GET /api/doctors/:doctorId/rating-summary
 * Public, unauthenticated endpoint returning rounded average, count, and star distribution.
 */
const getPublicDoctorRatingSummary = async (req, res, next) => {
  try {
    const doctorId =
      typeof req.params.doctorId === 'string' ? req.params.doctorId.trim() : '';

    if (!doctorId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Doctor ID is required.',
      });
    }

    const summary = await DoctorRatingSummary.findOne({ doctorId }).lean();
    return res.status(200).json({
      success: true,
      data: formatPublicRatingSummary(doctorId, summary),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/doctors/:doctorId
 * Safe public doctor profile endpoint (excludes private hospital/admin fields).
 */
const getPublicDoctorProfile = async (req, res, next) => {
  try {
    const doctorId =
      typeof req.params.doctorId === 'string' ? req.params.doctorId.trim() : '';

    if (!doctorId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Doctor ID is required.',
      });
    }

    const [hospital, summary] = await Promise.all([
      Hospital.findOne({ 'doctors.doctorId': doctorId }).select('-adminId').lean(),
      DoctorRatingSummary.findOne({ doctorId }).lean(),
    ]);

    if (!hospital) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Doctor not found.',
      });
    }

    const doctor = (hospital.doctors || []).find((d) => d.doctorId === doctorId);
    if (!doctor) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Doctor not found.',
      });
    }

    const category = (hospital.categories || []).find(
      (c) => c.name === doctor.specialization
    );
    const resolvedFee = resolveConsultationFee(hospital, category, doctor);

    return res.status(200).json({
      success: true,
      data: {
        doctorId: doctor.doctorId,
        name: doctor.name,
        specialization: doctor.specialization,
        hospitalId: String(hospital._id),
        hospitalName: hospital.name,
        hospitalAddress: hospital.address || '',
        consultationFee: resolvedFee.amount,
        currency: resolvedFee.currency,
        feeSource: resolvedFee.feeSource,
        ratingSummary: formatPublicRatingSummary(doctorId, summary),
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getPublicDoctorReviews,
  getPublicDoctorRatingSummary,
  getPublicDoctorProfile,
  serializePublicReview,
  formatPublicRatingSummary,
};
