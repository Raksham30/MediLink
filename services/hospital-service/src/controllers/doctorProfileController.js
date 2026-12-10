const crypto = require('crypto');
const Hospital = require('../models/Hospital');
const DoctorProfile = require('../models/DoctorProfile');
const DoctorVerification = require('../models/DoctorVerification');
const DoctorRatingSummary = require('../models/DoctorRatingSummary');
const { resolveConsultationFee } = require('../utils/pricing');
const { formatPublicRatingSummary } = require('./doctorReviewController');
const { calculateDoctorCompleteness } = require('../utils/doctorCompleteness');
const {
  validateVerificationDocument,
  uploadVerificationDoc,
} = require('../storage/verificationGridfsStorage');
const {
  fetchDoctorAccountFromAuth,
  dispatchVerificationNotification,
} = require('../clients/internalClients');

const PROTECTED_DOCTOR_FIELDS = [
  'doctorId',
  'verificationStatus',
  'verifiedAt',
  'verifiedBadgeText',
  'latestVerificationId',
  'lastRejectionReason',
  'ratingSummary',
  'averageRating',
  'totalReviews',
  'hospitals',
  'consultationFee',
  'consultationFees',
];

const sanitizeListInput = (val, maxItems = 15, maxLen = 100) => {
  if (Array.isArray(val)) {
    return val
      .map((item) => String(item || '').trim().slice(0, maxLen))
      .filter(Boolean)
      .slice(0, maxItems);
  }
  if (typeof val === 'string') {
    return val
      .split(',')
      .map((item) => item.trim().slice(0, maxLen))
      .filter(Boolean)
      .slice(0, maxItems);
  }
  return [];
};

const buildAffiliatedHospitals = async (doctorId) => {
  const hospitals = await Hospital.find({ 'doctors.doctorId': doctorId })
    .select('-adminId')
    .lean();

  return hospitals.map((hospital) => {
    const docEntry = (hospital.doctors || []).find((d) => d.doctorId === doctorId);
    const category = (hospital.categories || []).find(
      (c) => c.name === (docEntry?.specialization || '')
    );
    const resolvedFee = resolveConsultationFee(hospital, category, docEntry || {});
    return {
      hospitalId: String(hospital._id),
      hospitalName: hospital.name,
      hospitalAddress: hospital.address || '',
      specialization: docEntry?.specialization || '',
      consultationFee: resolvedFee.amount,
      currency: resolvedFee.currency,
      feeSource: resolvedFee.feeSource,
      doctorNameInHospital: docEntry?.name || '',
    };
  });
};

const getOrCreateDoctorProfile = async (doctorId) => {
  let profile = await DoctorProfile.findOne({ doctorId });
  const [affiliations, authAccount] = await Promise.all([
    buildAffiliatedHospitals(doctorId),
    fetchDoctorAccountFromAuth(doctorId),
  ]);

  if (!profile) {
    const firstHospitalDoc = affiliations[0] || {};
    profile = await DoctorProfile.findOneAndUpdate(
      { doctorId },
      {
        $setOnInsert: {
          doctorId,
          professionalName: authAccount?.name || firstHospitalDoc.doctorNameInHospital || 'Doctor',
          photoUrl: authAccount?.avatarUrl || '',
          specialization: firstHospitalDoc.specialization || 'General Medicine',
          verificationStatus: 'NOT_SUBMITTED',
        },
      },
      { upsert: true, new: true }
    );
  } else if (authAccount && typeof authAccount.avatarUrl === 'string' && authAccount.avatarUrl !== profile.photoUrl) {
    profile.photoUrl = authAccount.avatarUrl;
    await profile.save();
  }

  return { profile, affiliations, authAccount };
};

const formatDoctorSelfProfile = (profile, affiliations, summary, authAccount) => ({
  doctorId: profile.doctorId,
  professionalName: profile.professionalName,
  photoUrl: profile.photoUrl || authAccount?.avatarUrl || '',
  specialization: profile.specialization,
  qualifications: profile.qualifications || [],
  experienceYears: profile.experienceYears,
  bio: profile.bio || '',
  languages: profile.languages || [],
  registrationNumber: profile.registrationNumber || '',
  medicalCouncil: profile.medicalCouncil || '',
  registrationYear: profile.registrationYear,
  verificationStatus: profile.verificationStatus,
  verifiedAt: profile.verifiedAt || null,
  verifiedBadgeText:
    profile.verificationStatus === 'VERIFIED'
      ? DoctorProfile.VERIFIED_BADGE_TEXT
      : '',
  lastRejectionReason: profile.lastRejectionReason || '',
  latestVerificationId: profile.latestVerificationId ? String(profile.latestVerificationId) : null,
  hospitals: affiliations,
  ratingSummary: formatPublicRatingSummary(profile.doctorId, summary),
  accountVerification: {
    isEmailVerified: Boolean(authAccount?.isEmailVerified),
    isPhoneVerified: Boolean(authAccount?.isPhoneVerified),
  },
  completeness: calculateDoctorCompleteness(profile, authAccount),
  updatedAt: profile.updatedAt,
});

const getMyDoctorProfile = async (req, res, next) => {
  try {
    const doctorId = req.user.userId;
    const [{ profile, affiliations, authAccount }, summary] = await Promise.all([
      getOrCreateDoctorProfile(doctorId),
      DoctorRatingSummary.findOne({ doctorId }).lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        profile: formatDoctorSelfProfile(profile, affiliations, summary, authAccount),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const updateMyDoctorProfile = async (req, res, next) => {
  try {
    const body = req.body || {};
    for (const field of PROTECTED_DOCTOR_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `Cannot modify protected field "${field}".`,
        });
      }
    }

    const doctorId = req.user.userId;
    const [{ profile, affiliations, authAccount }, summary] = await Promise.all([
      getOrCreateDoctorProfile(doctorId),
      DoctorRatingSummary.findOne({ doctorId }).lean(),
    ]);

    if (typeof body.professionalName === 'string') {
      const name = body.professionalName.trim();
      if (!name || name.length > 120) {
        return res.status(400).json({
          success: false,
          code: 400,
          message: 'Professional name must be between 1 and 120 characters.',
        });
      }
      profile.professionalName = name;
    }

    if (typeof body.specialization === 'string') {
      profile.specialization = body.specialization.trim().slice(0, 120);
    }

    if (Object.prototype.hasOwnProperty.call(body, 'qualifications')) {
      profile.qualifications = sanitizeListInput(body.qualifications, 15, 120);
    }

    if (Object.prototype.hasOwnProperty.call(body, 'experienceYears')) {
      if (body.experienceYears === null || body.experienceYears === '') {
        profile.experienceYears = null;
      } else {
        const exp = Number(body.experienceYears);
        if (!Number.isFinite(exp) || exp < 0 || exp > 80) {
          return res.status(400).json({
            success: false,
            code: 400,
            message: 'Experience years must be between 0 and 80.',
          });
        }
        profile.experienceYears = Math.floor(exp);
      }
    }

    if (typeof body.bio === 'string') {
      profile.bio = body.bio.trim().slice(0, 2000);
    }

    if (Object.prototype.hasOwnProperty.call(body, 'languages')) {
      profile.languages = sanitizeListInput(body.languages, 15, 60);
    }

    if (typeof body.registrationNumber === 'string') {
      profile.registrationNumber = body.registrationNumber.trim().slice(0, 100);
    }

    if (typeof body.medicalCouncil === 'string') {
      profile.medicalCouncil = body.medicalCouncil.trim().slice(0, 150);
    }

    if (Object.prototype.hasOwnProperty.call(body, 'registrationYear')) {
      if (body.registrationYear === null || body.registrationYear === '') {
        profile.registrationYear = null;
      } else {
        const yr = Number(body.registrationYear);
        const currentYear = new Date().getFullYear();
        if (!Number.isInteger(yr) || yr < 1950 || yr > currentYear) {
          return res.status(400).json({
            success: false,
            code: 400,
            message: `Registration year must be between 1950 and ${currentYear}.`,
          });
        }
        profile.registrationYear = yr;
      }
    }

    await profile.save();

    return res.status(200).json({
      success: true,
      message: 'Doctor profile updated successfully.',
      data: {
        profile: formatDoctorSelfProfile(profile, affiliations, summary, authAccount),
      },
    });
  } catch (error) {
    return next(error);
  }
};

const submitDoctorVerification = async (req, res, next) => {
  try {
    const doctorId = req.user.userId;
    const { profile } = await getOrCreateDoctorProfile(doctorId);

    const body = req.body || {};
    const registrationNumber =
      typeof body.registrationNumber === 'string' && body.registrationNumber.trim()
        ? body.registrationNumber.trim().slice(0, 100)
        : profile.registrationNumber;
    const medicalCouncil =
      typeof body.medicalCouncil === 'string' && body.medicalCouncil.trim()
        ? body.medicalCouncil.trim().slice(0, 150)
        : profile.medicalCouncil;
    const qualifications = Object.prototype.hasOwnProperty.call(body, 'qualifications')
      ? sanitizeListInput(body.qualifications, 15, 120)
      : profile.qualifications;
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 1000) : '';

    if (!registrationNumber || !medicalCouncil) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Medical registration number and medical council are required for verification.',
      });
    }

    if (!Array.isArray(qualifications) || qualifications.length === 0) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'At least one qualification is required for verification.',
      });
    }

    const files = Array.isArray(req.files) ? req.files : [];
    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Upload at least one supporting credential document (PDF, JPEG, PNG, or WebP).',
      });
    }

    const docTypes = Array.isArray(body.docTypes)
      ? body.docTypes
      : typeof body.docType === 'string'
      ? [body.docType]
      : [];

    const uploadedDocs = [];
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      let detectedMime;
      try {
        detectedMime = validateVerificationDocument({
          buffer: file.buffer,
          mimetype: file.mimetype,
        });
      } catch (docErr) {
        return res.status(docErr.statusCode || 400).json({
          success: false,
          code: docErr.statusCode || 400,
          message: docErr.message,
        });
      }

      const docId = crypto.randomUUID();
      const stored = await uploadVerificationDoc({
        buffer: file.buffer,
        filename: `doctor_${doctorId}_${docId}`,
        contentType: detectedMime,
        metadata: {
          doctorId,
          docId,
          originalFilename: file.originalname || 'credential',
        },
      });

      const rawType = String(docTypes[i] || 'MEDICAL_REGISTRATION').toUpperCase();
      const validDocType = ['MEDICAL_REGISTRATION', 'DEGREE_CERTIFICATE', 'GOVERNMENT_ID', 'OTHER'].includes(rawType)
        ? rawType
        : 'MEDICAL_REGISTRATION';

      uploadedDocs.push({
        docId,
        fileId: stored.fileId,
        originalFilename: String(file.originalname || 'credential').slice(0, 255),
        mimeType: detectedMime,
        fileSize: file.buffer.length,
        docType: validDocType,
        uploadedAt: new Date(),
      });
    }

    const now = new Date();
    profile.registrationNumber = registrationNumber;
    profile.medicalCouncil = medicalCouncil;
    profile.qualifications = qualifications;

    const verification = await DoctorVerification.create({
      doctorId,
      status: 'PENDING',
      submittedSnapshot: {
        professionalName: profile.professionalName,
        specialization: profile.specialization,
        qualifications,
        experienceYears: profile.experienceYears,
        registrationNumber,
        medicalCouncil,
        registrationYear: profile.registrationYear,
      },
      documents: uploadedDocs,
      notes,
      submittedAt: now,
      auditTrail: [
        {
          action: 'SUBMITTED',
          actorUserId: doctorId,
          actorRole: 'doctor',
          reason: notes || 'Submitted credentials for verification.',
          at: now,
        },
      ],
    });

    profile.verificationStatus = 'PENDING';
    profile.verifiedAt = null;
    profile.verifiedBadgeText = '';
    profile.lastRejectionReason = '';
    profile.latestVerificationId = verification._id;
    await profile.save();

    await dispatchVerificationNotification({
      recipientId: doctorId,
      recipientRole: 'doctor',
      type: 'DOCTOR_VERIFICATION_SUBMITTED',
      title: 'Verification Request Submitted',
      message: 'Your professional credentials have been submitted for MediLink Admin review.',
      actionLabel: 'View Verification Status',
      deduplicationKey: `doc-verif-submitted:${verification._id.toString()}`,
      details: {
        doctorId,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Verification request submitted successfully.',
      data: {
        verification: {
          id: String(verification._id),
          status: verification.status,
          submittedAt: verification.submittedAt,
          documents: verification.documents.map((d) => ({
            docId: d.docId,
            originalFilename: d.originalFilename,
            mimeType: d.mimeType,
            fileSize: d.fileSize,
            docType: d.docType,
            uploadedAt: d.uploadedAt,
          })),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

const getMyVerificationStatus = async (req, res, next) => {
  try {
    const doctorId = req.user.userId;
    const [{ profile }, submissions] = await Promise.all([
      getOrCreateDoctorProfile(doctorId),
      DoctorVerification.find({ doctorId }).sort({ createdAt: -1 }).limit(10).lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        verificationStatus: profile.verificationStatus,
        verifiedAt: profile.verifiedAt || null,
        verifiedBadgeText:
          profile.verificationStatus === 'VERIFIED' ? DoctorProfile.VERIFIED_BADGE_TEXT : '',
        lastRejectionReason: profile.lastRejectionReason || '',
        submissions: submissions.map((s) => ({
          id: String(s._id),
          status: s.status,
          submittedAt: s.submittedAt,
          reviewedAt: s.reviewedAt,
          decision: s.decision,
          decisionReason: s.decisionReason,
          submittedSnapshot: s.submittedSnapshot,
          documents: (s.documents || []).map((d) => ({
            docId: d.docId,
            originalFilename: d.originalFilename,
            mimeType: d.mimeType,
            fileSize: d.fileSize,
            docType: d.docType,
            uploadedAt: d.uploadedAt,
          })),
        })),
      },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  PROTECTED_DOCTOR_FIELDS,
  getMyDoctorProfile,
  updateMyDoctorProfile,
  submitDoctorVerification,
  getMyVerificationStatus,
};
