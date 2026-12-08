const mongoose = require('mongoose');
const DoctorProfile = require('../models/DoctorProfile');
const DoctorVerification = require('../models/DoctorVerification');
const {
  getVerificationDocMetadata,
  getVerificationDocStream,
} = require('../storage/verificationGridfsStorage');
const { dispatchVerificationNotification } = require('../clients/internalClients');

const formatAdminVerification = (v, profile = null) => ({
  id: String(v._id),
  doctorId: v.doctorId,
  status: v.status,
  submittedSnapshot: v.submittedSnapshot || {},
  notes: v.notes || '',
  submittedAt: v.submittedAt,
  reviewedBy: v.reviewedBy || null,
  reviewedAt: v.reviewedAt || null,
  decision: v.decision || null,
  decisionReason: v.decisionReason || '',
  documents: (v.documents || []).map((d) => ({
    docId: d.docId,
    originalFilename: d.originalFilename,
    mimeType: d.mimeType,
    fileSize: d.fileSize,
    docType: d.docType,
    uploadedAt: d.uploadedAt,
  })),
  auditTrail: v.auditTrail || [],
  doctorProfile: profile
    ? {
        professionalName: profile.professionalName,
        specialization: profile.specialization,
        verificationStatus: profile.verificationStatus,
        photoUrl: profile.photoUrl || '',
      }
    : null,
});

const listDoctorVerifications = async (req, res, next) => {
  try {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : 'ALL';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const filter = {};
    if (rawStatus !== 'ALL' && ['PENDING', 'VERIFIED', 'REJECTED', 'REVOKED'].includes(rawStatus)) {
      filter.status = rawStatus;
    }

    const [items, total] = await Promise.all([
      DoctorVerification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      DoctorVerification.countDocuments(filter),
    ]);

    const doctorIds = [...new Set(items.map((i) => i.doctorId))];
    const profiles = await DoctorProfile.find({ doctorId: { $in: doctorIds } }).lean();
    const profileMap = new Map(profiles.map((p) => [p.doctorId, p]));

    return res.status(200).json({
      success: true,
      data: {
        verifications: items.map((v) => formatAdminVerification(v, profileMap.get(v.doctorId) || null)),
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      },
    });
  } catch (error) {
    return next(error);
  }
};

const getDoctorVerificationById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const verification = await DoctorVerification.findById(id).lean();
    if (!verification) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const profile = await DoctorProfile.findOne({ doctorId: verification.doctorId }).lean();
    return res.status(200).json({
      success: true,
      data: { verification: formatAdminVerification(verification, profile) },
    });
  } catch (error) {
    return next(error);
  }
};

const streamVerificationDocument = async (req, res, next) => {
  try {
    const { id, docId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const verification = await DoctorVerification.findById(id).lean();
    if (!verification) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const docEntry = (verification.documents || []).find((d) => d.docId === docId);
    if (!docEntry) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification document not found.' });
    }

    const meta = await getVerificationDocMetadata(docEntry.fileId);
    if (!meta) {
      return res.status(404).json({ success: false, code: 404, message: 'Document file missing from storage.' });
    }

    res.setHeader('Content-Type', docEntry.mimeType || meta.contentType || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${String(docEntry.originalFilename || 'credential').replace(/"/g, '')}"`
    );

    const stream = getVerificationDocStream(docEntry.fileId);
    stream.on('error', (err) => next(err));
    return stream.pipe(res);
  } catch (error) {
    return next(error);
  }
};

const approveDoctorVerification = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const verification = await DoctorVerification.findById(id);
    if (!verification) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    const now = new Date();
    const adminUserId = req.user.userId;

    verification.status = 'VERIFIED';
    verification.decision = 'APPROVED';
    verification.decisionReason = reason;
    verification.reviewedBy = adminUserId;
    verification.reviewedAt = now;
    verification.auditTrail.push({
      action: 'APPROVED',
      actorUserId: adminUserId,
      actorRole: 'admin',
      reason: reason || 'Credentials verified by MediLink admin.',
      at: now,
    });
    await verification.save();

    const profile = await DoctorProfile.findOneAndUpdate(
      { doctorId: verification.doctorId },
      {
        $set: {
          verificationStatus: 'VERIFIED',
          verifiedAt: now,
          verifiedBadgeText: DoctorProfile.VERIFIED_BADGE_TEXT,
          lastRejectionReason: '',
          latestVerificationId: verification._id,
        },
      },
      { new: true, upsert: true }
    );

    await dispatchVerificationNotification({
      recipientId: verification.doctorId,
      recipientRole: 'doctor',
      type: 'DOCTOR_VERIFICATION_APPROVED',
      title: 'Credentials Verified',
      message: 'Your professional credentials have been approved by MediLink. Your public profile now displays a verified badge.',
      actionLabel: 'View Profile',
      deduplicationKey: `doc-verif-approved:${verification._id.toString()}:${now.getTime()}`,
      details: { doctorId: verification.doctorId },
    });

    return res.status(200).json({
      success: true,
      message: 'Doctor verification approved.',
      data: { verification: formatAdminVerification(verification, profile) },
    });
  } catch (error) {
    return next(error);
  }
};

const rejectDoctorVerification = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    if (!reason) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'A rejection reason is required.',
      });
    }

    const verification = await DoctorVerification.findById(id);
    if (!verification) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const now = new Date();
    const adminUserId = req.user.userId;

    verification.status = 'REJECTED';
    verification.decision = 'REJECTED';
    verification.decisionReason = reason;
    verification.reviewedBy = adminUserId;
    verification.reviewedAt = now;
    verification.auditTrail.push({
      action: 'REJECTED',
      actorUserId: adminUserId,
      actorRole: 'admin',
      reason,
      at: now,
    });
    await verification.save();

    const profile = await DoctorProfile.findOneAndUpdate(
      { doctorId: verification.doctorId },
      {
        $set: {
          verificationStatus: 'REJECTED',
          verifiedAt: null,
          verifiedBadgeText: '',
          lastRejectionReason: reason,
          latestVerificationId: verification._id,
        },
      },
      { new: true, upsert: true }
    );

    await dispatchVerificationNotification({
      recipientId: verification.doctorId,
      recipientRole: 'doctor',
      type: 'DOCTOR_VERIFICATION_REJECTED',
      title: 'Verification Requires Attention',
      message: `Your credential verification was rejected: ${reason}`,
      actionLabel: 'Resubmit Credentials',
      deduplicationKey: `doc-verif-rejected:${verification._id.toString()}:${now.getTime()}`,
      details: { doctorId: verification.doctorId },
    });

    return res.status(200).json({
      success: true,
      message: 'Doctor verification rejected.',
      data: { verification: formatAdminVerification(verification, profile) },
    });
  } catch (error) {
    return next(error);
  }
};

const revokeDoctorVerification = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    if (!reason) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'A revocation reason is required.',
      });
    }

    const verification = await DoctorVerification.findById(id);
    if (!verification) {
      return res.status(404).json({ success: false, code: 404, message: 'Verification record not found.' });
    }

    const now = new Date();
    const adminUserId = req.user.userId;

    verification.status = 'REVOKED';
    verification.decision = 'REVOKED';
    verification.decisionReason = reason;
    verification.reviewedBy = adminUserId;
    verification.reviewedAt = now;
    verification.auditTrail.push({
      action: 'REVOKED',
      actorUserId: adminUserId,
      actorRole: 'admin',
      reason,
      at: now,
    });
    await verification.save();

    const profile = await DoctorProfile.findOneAndUpdate(
      { doctorId: verification.doctorId },
      {
        $set: {
          verificationStatus: 'REVOKED',
          verifiedAt: null,
          verifiedBadgeText: '',
          lastRejectionReason: reason,
          latestVerificationId: verification._id,
        },
      },
      { new: true, upsert: true }
    );

    await dispatchVerificationNotification({
      recipientId: verification.doctorId,
      recipientRole: 'doctor',
      type: 'DOCTOR_VERIFICATION_REVOKED',
      title: 'Credential Verification Revoked',
      message: `Your credential verification was revoked: ${reason}`,
      actionLabel: 'Update Credentials',
      deduplicationKey: `doc-verif-revoked:${verification._id.toString()}:${now.getTime()}`,
      details: { doctorId: verification.doctorId },
    });

    return res.status(200).json({
      success: true,
      message: 'Doctor verification revoked.',
      data: { verification: formatAdminVerification(verification, profile) },
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  listDoctorVerifications,
  getDoctorVerificationById,
  streamVerificationDocument,
  approveDoctorVerification,
  rejectDoctorVerification,
  revokeDoctorVerification,
};
