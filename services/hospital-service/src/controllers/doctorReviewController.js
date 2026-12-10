const DoctorReview = require('../models/DoctorReview');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const DoctorProfile = require('../models/DoctorProfile');
const Hospital = require('../models/Hospital');
const { resolveConsultationFee } = require('../utils/pricing');
const {
  attachDoctorRatingSummaries,
  sortDoctorsByRating,
} = require('../utils/doctorRatings');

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

const safeFetchDoctorProfile = async (doctorId) => {
  try {
    return await DoctorProfile.findOne({ doctorId }).lean();
  } catch {
    return null;
  }
};

const safeFetchDoctorProfilesMap = async (doctorIds) => {
  try {
    if (!doctorIds.length) return new Map();
    const profiles = await DoctorProfile.find({ doctorId: { $in: doctorIds } }).lean();
    return new Map((profiles || []).map((p) => [p.doctorId, p]));
  } catch {
    return new Map();
  }
};

/**
 * GET /api/doctors/:doctorId
 * Safe public doctor profile endpoint (excludes private hospital/admin fields, personal phone/email, and verification docs).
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

    const [hospitals, summary, doctorProfile] = await Promise.all([
      Hospital.find({ 'doctors.doctorId': doctorId }).select('-adminId').lean(),
      DoctorRatingSummary.findOne({ doctorId }).lean(),
      safeFetchDoctorProfile(doctorId),
    ]);

    const hospital = Array.isArray(hospitals) ? hospitals[0] : null;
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

    const affiliatedHospitals = hospitals.map((h) => {
      const dEntry = (h.doctors || []).find((d) => d.doctorId === doctorId) || doctor;
      const cat = (h.categories || []).find((c) => c.name === dEntry.specialization);
      const fee = resolveConsultationFee(h, cat, dEntry);
      return {
        hospitalId: String(h._id),
        hospitalName: h.name,
        hospitalAddress: h.address || '',
        consultationFee: fee.amount,
        currency: fee.currency,
        feeSource: fee.feeSource,
      };
    });

    const isVerifiedDoctor = doctorProfile?.verificationStatus === 'VERIFIED';

    return res.status(200).json({
      success: true,
      data: {
        doctorId: doctor.doctorId,
        name: doctorProfile?.professionalName || doctor.name,
        photoUrl: doctorProfile?.photoUrl || '',
        specialization: doctorProfile?.specialization || doctor.specialization,
        qualifications: Array.isArray(doctorProfile?.qualifications) ? doctorProfile.qualifications : [],
        experienceYears:
          typeof doctorProfile?.experienceYears === 'number' ? doctorProfile.experienceYears : null,
        bio: doctorProfile?.bio || '',
        languages: Array.isArray(doctorProfile?.languages) ? doctorProfile.languages : [],
        verificationStatus: doctorProfile?.verificationStatus || 'NOT_SUBMITTED',
        isVerified: isVerifiedDoctor,
        verifiedBadgeText: isVerifiedDoctor ? DoctorProfile.VERIFIED_BADGE_TEXT : '',
        hospitalId: String(hospital._id),
        hospitalName: hospital.name,
        hospitalAddress: hospital.address || '',
        hospitals: affiliatedHospitals,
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

/**
 * GET /api/doctors
 * Public doctor search/list endpoint with batched ratingSummary and Highest Rated sort.
 */
const searchPublicDoctors = async (req, res, next) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const specialization =
      typeof req.query.specialization === 'string'
        ? req.query.specialization.trim().toLowerCase()
        : '';
    const hospitalId =
      typeof req.query.hospitalId === 'string' ? req.query.hospitalId.trim() : '';
    const sort =
      typeof req.query.sort === 'string' ? req.query.sort.trim().toLowerCase() : 'default';

    const hospitalFilter = hospitalId ? { _id: hospitalId } : {};
    const hospitals = await Hospital.find(hospitalFilter).select('-adminId').lean();

    const formattedHospitals = hospitals.map((h) => ({
      ...h,
      doctors: (h.doctors || []).map((doc) => {
        const category = (h.categories || []).find(
          (c) => c.name === doc.specialization
        );
        const resolvedFee = resolveConsultationFee(h, category, doc);
        return {
          doctorId: doc.doctorId,
          name: doc.name,
          specialization: doc.specialization,
          hospitalId: String(h._id),
          hospitalName: h.name,
          hospitalAddress: h.address || '',
          consultationFee: resolvedFee.amount,
          currency: resolvedFee.currency,
          feeSource: resolvedFee.feeSource,
        };
      }),
    }));

    await attachDoctorRatingSummaries(formattedHospitals);

    let doctors = formattedHospitals.flatMap((h) => h.doctors || []);
    const profileMap = await safeFetchDoctorProfilesMap([
      ...new Set(doctors.map((d) => d.doctorId).filter(Boolean)),
    ]);

    doctors = doctors.map((d) => {
      const dp = profileMap.get(d.doctorId);
      const isVerified = dp?.verificationStatus === 'VERIFIED';
      return {
        ...d,
        name: dp?.professionalName || d.name,
        photoUrl: dp?.photoUrl || '',
        qualifications: Array.isArray(dp?.qualifications) ? dp.qualifications : [],
        experienceYears: typeof dp?.experienceYears === 'number' ? dp.experienceYears : null,
        verificationStatus: dp?.verificationStatus || 'NOT_SUBMITTED',
        isVerified,
        verifiedBadgeText: isVerified ? DoctorProfile.VERIFIED_BADGE_TEXT : '',
      };
    });

    if (specialization) {
      doctors = doctors.filter(
        (d) => (d.specialization || '').toLowerCase() === specialization
      );
    }

    if (q) {
      doctors = doctors.filter(
        (d) =>
          (d.name || '').toLowerCase().includes(q) ||
          (d.specialization || '').toLowerCase().includes(q) ||
          (d.hospitalName || '').toLowerCase().includes(q)
      );
    }

    if (sort === 'highest_rated' || sort === 'rating') {
      doctors = sortDoctorsByRating(doctors);
    } else if (sort === 'name') {
      doctors = [...doctors].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || ''))
      );
    }

    return res.status(200).json({
      success: true,
      count: doctors.length,
      data: { doctors },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/doctors/me/reviews
 * Read-only authenticated doctor endpoint. Resolves doctorId strictly from JWT (req.user.userId).
 * Returns only safe public review fields (never patientId, appointmentId, hospitalId, or moderation data).
 */
const getMyDoctorReviews = async (req, res, next) => {
  try {
    const doctorId =
      typeof req.user?.userId === 'string' ? req.user.userId.trim() : '';

    if (!doctorId) {
      return res.status(401).json({
        success: false,
        code: 401,
        message: 'Authentication required.',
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

    const [summary, reviews, total] = await Promise.all([
      DoctorRatingSummary.findOne({ doctorId }).lean(),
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
        ratingSummary: formatPublicRatingSummary(doctorId, summary),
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

module.exports = {
  searchPublicDoctors,
  getMyDoctorReviews,
  getPublicDoctorReviews,
  getPublicDoctorRatingSummary,
  getPublicDoctorProfile,
  serializePublicReview,
  formatPublicRatingSummary,
};
