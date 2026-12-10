const mongoose = require('mongoose');
const Consultation = require('../models/Consultation');
const { ATTACHMENT_CATEGORIES } = Consultation;
const FollowUpReminder = require('../models/FollowUpReminder');
const MedicalReport = require('../models/MedicalReport');
const MedicalReportShare = require('../models/MedicalReportShare');
const MedicalReportAuditLog = require('../models/MedicalReportAuditLog');
const { getStorageProvider } = require('../storage');
const authClient = require('../services/authClient');
const appointmentClient = require('../services/appointmentClient');
const { generatePrescriptionPdfBuffer } = require('../utils/prescriptionPdf');
const {
  generateStoredFilename,
  sanitizeOriginalFilename,
  validatePdfBuffer,
} = require('../utils/pdfValidation');
const { serializeReport } = require('./medicalReportController');

function serializeConsultation(doc) {
  return {
    id: String(doc._id),
    appointmentId: doc.appointmentId,
    bookedByUserId: doc.bookedByUserId,
    patientType: doc.patientType,
    patientUserId: doc.patientUserId || null,
    dependentId: doc.dependentId || null,
    patientSnapshot: doc.patientSnapshot || { fullName: 'Patient' },
    doctorId: doc.doctorId,
    doctorSnapshot: doc.doctorSnapshot || {},
    hospitalId: doc.hospitalId,
    hospitalSnapshot: doc.hospitalSnapshot || {},
    symptoms: doc.symptoms || '',
    assessment: doc.assessment || '',
    prescriptions: doc.prescriptions || [],
    testsRecommended: doc.testsRecommended || [],
    additionalRemarks: doc.additionalRemarks || '',
    followUp: doc.followUp || { recommended: false },
    sharedReportReferences: doc.sharedReportReferences || [],
    attachments: doc.attachments || [],
    status: doc.status,
    version: doc.version || 1,
    amendments: doc.amendments || [],
    finalizedAt: doc.finalizedAt || null,
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

/**
 * GET /api/consultations/appointment/:appointmentId
 * Doctor opens or resumes consultation workspace for an assigned appointment.
 */
const getOrCreateByAppointment = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const doctorId = req.user.userId;

    const appt = await appointmentClient.getShareEligibility(appointmentId);
    if (!appt || String(appt.doctorId) !== String(doctorId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not assigned to this appointment.',
      });
    }

    let consultation = await Consultation.findOne({ appointmentId }).lean();
    if (!consultation) {
      const activeShares = await MedicalReportShare.find({
        appointmentId,
        doctorId,
        status: 'ACTIVE',
      })
        .select('_id reportId')
        .lean();

      consultation = await Consultation.create({
        appointmentId,
        bookedByUserId: appt.bookedByUserId,
        patientType: appt.patientType || 'SELF',
        patientUserId:
          appt.patientType === 'DEPENDENT' ? null : appt.bookedByUserId,
        dependentId: appt.dependentId || null,
        patientSnapshot: appt.patientSnapshot || { fullName: 'Patient' },
        doctorId,
        doctorSnapshot: {
          name: req.user.name ? `Dr. ${req.user.name}` : 'Doctor',
          specialization: '',
        },
        hospitalId: appt.hospitalId,
        hospitalSnapshot: { name: 'MediLink Hospital', address: '' },
        sharedReportReferences: activeShares.map((s) => ({
          reportId: String(s.reportId),
          accessGrantId: String(s._id),
        })),
        status: 'DRAFT',
        auditTrail: [
          {
            action: 'draft_created',
            actorUserId: doctorId,
            actorRole: 'doctor',
          },
        ],
      });
    }

    return res.status(200).json({
      success: true,
      data: {
        consultation: serializeConsultation(consultation),
        appointment: appt,
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code || error.statusCode,
        message: error.message,
      });
    }
    next(error);
  }
};

/**
 * PUT /api/consultations/appointment/:appointmentId/draft
 * Save or autosave consultation draft.
 */
const saveDraft = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const doctorId = req.user.userId;

    const consultation = await Consultation.findOne({ appointmentId });
    if (!consultation) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Consultation draft not found.',
      });
    }

    if (String(consultation.doctorId) !== String(doctorId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Only the assigned doctor can edit this consultation.',
      });
    }

    if (consultation.status === 'FINALIZED') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'Finalized consultations cannot be edited directly. Use amendments.',
      });
    }

    const {
      symptoms,
      assessment,
      prescriptions,
      testsRecommended,
      additionalRemarks,
      followUp,
      doctorSnapshot,
      hospitalSnapshot,
    } = req.body || {};

    if (typeof symptoms === 'string') consultation.symptoms = symptoms;
    if (typeof assessment === 'string') consultation.assessment = assessment;
    if (Array.isArray(prescriptions)) consultation.prescriptions = prescriptions;
    if (Array.isArray(testsRecommended)) {
      consultation.testsRecommended = testsRecommended
        .map((t) => String(t).trim())
        .filter(Boolean);
    }
    if (typeof additionalRemarks === 'string') {
      consultation.additionalRemarks = additionalRemarks;
    }
    if (followUp && typeof followUp === 'object') {
      consultation.followUp = {
        recommended: Boolean(followUp.recommended),
        recommendedDate: followUp.recommendedDate
          ? new Date(followUp.recommendedDate)
          : null,
        notes: typeof followUp.notes === 'string' ? followUp.notes.trim() : '',
        dependentId:
          consultation.patientType === 'DEPENDENT'
            ? consultation.dependentId
            : null,
      };
    }
    if (doctorSnapshot?.name) {
      consultation.doctorSnapshot = {
        name: String(doctorSnapshot.name).trim(),
        specialization: String(doctorSnapshot.specialization || '').trim(),
      };
    }
    if (hospitalSnapshot?.name) {
      consultation.hospitalSnapshot = {
        name: String(hospitalSnapshot.name).trim(),
        address: String(hospitalSnapshot.address || '').trim(),
      };
    }

    consultation.auditTrail.push({
      action: 'draft_saved',
      actorUserId: doctorId,
      actorRole: 'doctor',
    });

    await consultation.save();

    return res.status(200).json({
      success: true,
      message: 'Consultation draft saved.',
      data: { consultation: serializeConsultation(consultation) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/consultations/:id/complete
 * Finalizes consultation, publishes draft attachments to the actual patient,
 * creates follow-up reminder & idempotent notifications, and finalizes appointment.
 */
const completeConsultation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const doctorId = req.user.userId;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Consultation not found.',
      });
    }

    const consultation = await Consultation.findById(id);
    if (!consultation) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Consultation not found.',
      });
    }

    if (String(consultation.doctorId) !== String(doctorId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Only the assigned doctor can complete this consultation.',
      });
    }

    if (consultation.status !== 'FINALIZED') {
      consultation.status = 'FINALIZED';
      consultation.finalizedAt = new Date();
      consultation.auditTrail.push({
        action: 'finalized',
        actorUserId: doctorId,
        actorRole: 'doctor',
      });
      await consultation.save();
    }

    // Publish all draft attachments to the actual patient's records
    const attachmentIds = (consultation.attachments || []).map((a) => a.reportId);
    if (attachmentIds.length > 0) {
      await MedicalReport.updateMany(
        {
          _id: { $in: attachmentIds },
          consultationId: String(consultation._id),
          status: 'ACTIVE',
        },
        { $set: { isPublished: true } }
      );
    }

    // Finalize appointment in Appointment Service (also sends REVIEW_REQUEST & expires shares)
    await appointmentClient.finalizeAppointment(consultation.appointmentId).catch((err) => {
      console.error('[Consultation] Failed to finalize appointment:', err.message);
    });

    // Follow-up reminder & idempotent notification (no clinical details in preview)
    if (
      consultation.followUp?.recommended &&
      consultation.followUp?.recommendedDate
    ) {
      await FollowUpReminder.findOneAndUpdate(
        { consultationId: consultation._id },
        {
          $setOnInsert: {
            consultationId: consultation._id,
            appointmentId: consultation.appointmentId,
            bookedByUserId: consultation.bookedByUserId,
            patientType: consultation.patientType,
            dependentId: consultation.dependentId || null,
            patientName: consultation.patientSnapshot?.fullName || 'Patient',
            doctorId: consultation.doctorId,
            doctorName: consultation.doctorSnapshot?.name || 'Doctor',
            hospitalId: consultation.hospitalId,
            hospitalName: consultation.hospitalSnapshot?.name || 'Hospital',
            recommendedDate: consultation.followUp.recommendedDate,
            notes: consultation.followUp.notes || '',
            status: 'PENDING',
          },
        },
        { upsert: true, new: true }
      );

      const followUpMsg =
        consultation.patientType === 'DEPENDENT'
          ? 'A follow-up consultation has been recommended for your family member.'
          : 'A follow-up consultation has been recommended by your doctor.';

      await appointmentClient
        .dispatchNotification({
          recipientId: consultation.bookedByUserId,
          recipientRole: 'patient',
          appointmentId: consultation.appointmentId,
          type: 'FOLLOW_UP_RECOMMENDED',
          title: 'Follow-Up Recommended',
          message: followUpMsg,
          actionLabel: 'Book Follow-Up',
          deduplicationKey: `FOLLOW_UP:${consultation.appointmentId}`,
          details: {
            appointmentId: consultation.appointmentId,
            doctorId: consultation.doctorId,
            hospitalId: consultation.hospitalId,
            dependentId: consultation.dependentId || null,
            patientType: consultation.patientType,
          },
        })
        .catch(() => {});
    }

    // Notify booker if doctor uploaded consultation reports/attachments
    if (attachmentIds.length > 0) {
      await appointmentClient
        .dispatchNotification({
          recipientId: consultation.bookedByUserId,
          recipientRole: 'patient',
          appointmentId: consultation.appointmentId,
          type: 'CONSULTATION_REPORT_AVAILABLE',
          title: 'Consultation Report Available',
          message:
            consultation.patientType === 'DEPENDENT'
              ? 'New consultation documents are available in your family member’s medical records.'
              : 'New consultation documents are available in your medical records.',
          actionLabel: 'View Medical Records',
          deduplicationKey: `CONSULTATION_REPORT:${consultation.appointmentId}`,
          details: {
            appointmentId: consultation.appointmentId,
            doctorId: consultation.doctorId,
            hospitalId: consultation.hospitalId,
            dependentId: consultation.dependentId || null,
            patientType: consultation.patientType,
          },
        })
        .catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Consultation finalized.',
      data: { consultation: serializeConsultation(consultation) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/consultations/:id/amend
 * Appends a versioned amendment to a FINALIZED consultation.
 */
const amendConsultation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const doctorId = req.user.userId;
    const { reason, notes, additionalRemarks = '' } = req.body || {};

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }

    const consultation = await Consultation.findById(id);
    if (!consultation) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }
    if (String(consultation.doctorId) !== String(doctorId)) {
      return res.status(403).json({ success: false, code: 403, message: 'Forbidden.' });
    }
    if (consultation.status !== 'FINALIZED') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'Only finalized consultations can be amended.',
      });
    }

    if (!reason || !String(reason).trim() || !notes || !String(notes).trim()) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Amendment reason and notes are required.',
      });
    }

    const nextVersion = (consultation.version || 1) + 1;
    consultation.version = nextVersion;
    consultation.amendments.push({
      version: nextVersion,
      reason: String(reason).trim(),
      notes: String(notes).trim(),
      additionalRemarks: String(additionalRemarks || '').trim(),
      amendedBy: doctorId,
      amendedAt: new Date(),
    });
    consultation.auditTrail.push({
      action: `amended_v${nextVersion}`,
      actorUserId: doctorId,
      actorRole: 'doctor',
    });
    await consultation.save();

    return res.status(200).json({
      success: true,
      message: 'Consultation amendment recorded.',
      data: { consultation: serializeConsultation(consultation) },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/:id/shared-reports
 * Lists only currently ACTIVE shares for this consultation's appointment.
 */
const getSharedReports = async (req, res, next) => {
  try {
    const { id } = req.params;
    const doctorId = req.user.userId;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }

    const consultation = await Consultation.findById(id).lean();
    if (!consultation || String(consultation.doctorId) !== String(doctorId)) {
      return res.status(403).json({ success: false, code: 403, message: 'Forbidden.' });
    }

    const apptEligibility = await appointmentClient.getShareEligibility(
      consultation.appointmentId
    );
    if (!apptEligibility?.shareEligible) {
      return res.status(200).json({ success: true, data: { reports: [] } });
    }

    const now = new Date();
    const shares = await MedicalReportShare.find({
      appointmentId: consultation.appointmentId,
      doctorId,
      status: 'ACTIVE',
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    }).lean();

    if (shares.length === 0) {
      return res.status(200).json({ success: true, data: { reports: [] } });
    }

    const reportIds = shares.map((s) => s.reportId);
    const reports = await MedicalReport.find({
      _id: { $in: reportIds },
      status: 'ACTIVE',
    }).lean();

    return res.status(200).json({
      success: true,
      data: {
        reports: reports.map(serializeReport),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/consultations/:id/attachments
 * Assigned doctor uploads a PDF attachment while consultation is in DRAFT.
 */
const uploadAttachment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const doctorId = req.user.userId;
    const { title, category = 'Consultation Summary', description = '' } =
      req.body || {};

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }

    const consultation = await Consultation.findById(id);
    if (!consultation) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }
    if (String(consultation.doctorId) !== String(doctorId)) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: Only the assigned doctor can upload attachments.',
      });
    }
    if (consultation.status === 'FINALIZED') {
      return res.status(409).json({
        success: false,
        code: 409,
        message: 'Cannot upload attachments to a finalized consultation.',
      });
    }

    if (!req.file?.buffer) {
      return res.status(400).json({ success: false, code: 400, message: 'A PDF file is required.' });
    }
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    if (!cleanTitle) {
      return res.status(400).json({ success: false, code: 400, message: 'Attachment title is required.' });
    }

    const pdfCheck = await validatePdfBuffer(req.file.buffer);
    if (!pdfCheck.valid) {
      return res.status(pdfCheck.statusCode || 400).json({
        success: false,
        code: pdfCheck.statusCode || 400,
        message: pdfCheck.message,
      });
    }

    const storage = getStorageProvider();
    const stored = await storage.uploadFile({
      buffer: req.file.buffer,
      filename: generateStoredFilename(),
      contentType: 'application/pdf',
      metadata: {
        consultationId: String(consultation._id),
        appointmentId: consultation.appointmentId,
        ownerUserId: consultation.bookedByUserId,
        patientType: consultation.patientType,
        dependentId: consultation.dependentId || null,
      },
    });

    const mappedCategory = ATTACHMENT_CATEGORIES.includes(category)
      ? category
      : 'Consultation Summary';

    let report;
    try {
      report = await MedicalReport.create({
        ownerUserId: consultation.bookedByUserId,
        patientType: consultation.patientType,
        dependentId: consultation.dependentId || null,
        title: cleanTitle,
        category: 'Other',
        description: typeof description === 'string' ? description.trim() : '',
        hospitalName: consultation.hospitalSnapshot?.name || '',
        doctorName: consultation.doctorSnapshot?.name || '',
        source: 'DOCTOR_UPLOAD',
        isPublished: false, // Unpublished while consultation is DRAFT
        consultationId: String(consultation._id),
        appointmentId: consultation.appointmentId,
        storage: {
          provider: stored.provider,
          fileId: stored.fileId,
          originalFileName: sanitizeOriginalFilename(req.file.originalname),
          mimeType: 'application/pdf',
          fileSize: pdfCheck.fileSize,
          checksum: pdfCheck.checksum,
          pageCount: pdfCheck.pageCount,
        },
        uploadedBy: { userId: doctorId, role: 'doctor' },
        status: 'ACTIVE',
      });
    } catch (err) {
      await storage.deleteFile(stored.fileId).catch(() => {});
      throw err;
    }

    consultation.attachments.push({
      reportId: String(report._id),
      title: cleanTitle,
      category: mappedCategory,
      uploadedAt: new Date(),
    });
    await consultation.save();

    return res.status(201).json({
      success: true,
      message: 'Attachment added to consultation draft.',
      data: {
        attachment: {
          reportId: String(report._id),
          title: cleanTitle,
          category: mappedCategory,
          fileSize: pdfCheck.fileSize,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/:id/attachments
 */
const listAttachments = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }
    const consultation = await Consultation.findById(id).lean();
    if (!consultation || String(consultation.doctorId) !== String(req.user.userId)) {
      return res.status(403).json({ success: false, code: 403, message: 'Forbidden.' });
    }
    return res.status(200).json({
      success: true,
      data: { attachments: consultation.attachments || [] },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/consultations/:id/attachments/:reportId
 * Allowed ONLY while consultation is DRAFT. Finalized attachments cannot be deleted.
 */
const deleteDraftAttachment = async (req, res, next) => {
  try {
    const { id, reportId } = req.params;
    const doctorId = req.user.userId;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }

    const consultation = await Consultation.findById(id);
    if (!consultation) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }
    if (String(consultation.doctorId) !== String(doctorId)) {
      return res.status(403).json({ success: false, code: 403, message: 'Forbidden.' });
    }
    if (consultation.status === 'FINALIZED') {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Finalized consultation attachments cannot be deleted. Use amendments instead.',
      });
    }

    consultation.attachments = (consultation.attachments || []).filter(
      (a) => String(a.reportId) !== String(reportId)
    );
    await consultation.save();

    if (mongoose.Types.ObjectId.isValid(reportId)) {
      const rep = await MedicalReport.findOne({
        _id: reportId,
        consultationId: String(consultation._id),
      });
      if (rep) {
        rep.status = 'DELETED';
        rep.deletedAt = new Date();
        await rep.save();
        await getStorageProvider().deleteFile(rep.storage.fileId).catch(() => {});
      }
    }

    return res.status(200).json({
      success: true,
      message: 'Draft attachment removed.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/me
 * Patient's own SELF consultation history only (never mixes dependent consultations).
 */
const getMyConsultations = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const [consultations, reminders] = await Promise.all([
      Consultation.find({
        bookedByUserId: ownerUserId,
        patientType: 'SELF',
        status: 'FINALIZED',
      })
        .sort({ finalizedAt: -1, createdAt: -1 })
        .lean(),
      FollowUpReminder.find({
        bookedByUserId: ownerUserId,
        patientType: 'SELF',
        status: 'PENDING',
      })
        .sort({ recommendedDate: 1 })
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        consultations: consultations.map(serializeConsultation),
        followUpReminders: reminders,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/family/:dependentId
 * Owner-verified family member medical records (consultations, reports, follow-ups).
 */
const getFamilyConsultations = async (req, res, next) => {
  try {
    const ownerUserId = req.user.userId;
    const { dependentId } = req.params;

    const dependent = await authClient.validateDependentPatient(
      ownerUserId,
      dependentId
    );

    const [consultations, reports, reminders] = await Promise.all([
      Consultation.find({
        bookedByUserId: ownerUserId,
        patientType: 'DEPENDENT',
        dependentId: String(dependentId),
        status: 'FINALIZED',
      })
        .sort({ finalizedAt: -1, createdAt: -1 })
        .lean(),
      MedicalReport.find({
        ownerUserId,
        patientType: 'DEPENDENT',
        dependentId: String(dependentId),
        status: 'ACTIVE',
        isPublished: { $ne: false },
      })
        .sort({ createdAt: -1 })
        .lean(),
      FollowUpReminder.find({
        bookedByUserId: ownerUserId,
        patientType: 'DEPENDENT',
        dependentId: String(dependentId),
        status: 'PENDING',
      })
        .sort({ recommendedDate: 1 })
        .lean(),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        dependent,
        caregiverAuthorization: {
          status: 'OWNER_AUTHORIZED',
          note: 'Managed by account owner with recorded booking consent.',
        },
        consultations: consultations.map(serializeConsultation),
        reports: reports.map(serializeReport),
        followUpReminders: reminders,
      },
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code || error.statusCode,
        message: error.message,
      });
    }
    next(error);
  }
};

/**
 * GET /api/consultations/:id/prescription-pdf
 */
const getPrescriptionPdf = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, code: 404, message: 'Consultation not found.' });
    }

    const consultation = await Consultation.findById(id).lean();
    if (!consultation || consultation.status !== 'FINALIZED') {
      return res.status(404).json({ success: false, code: 404, message: 'Prescription not found.' });
    }

    const isOwner =
      req.user.role === 'patient' &&
      String(consultation.bookedByUserId) === String(req.user.userId);
    const isDoctor =
      req.user.role === 'doctor' &&
      String(consultation.doctorId) === String(req.user.userId);

    if (!isOwner && !isDoctor) {
      return res.status(404).json({ success: false, code: 404, message: 'Prescription not found.' });
    }

    const pdfBuffer = await generatePrescriptionPdfBuffer(consultation);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="prescription-${String(consultation._id)}.pdf"`
    );
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getOrCreateByAppointment,
  saveDraft,
  completeConsultation,
  amendConsultation,
  getSharedReports,
  uploadAttachment,
  listAttachments,
  deleteDraftAttachment,
  getMyConsultations,
  getFamilyConsultations,
  getPrescriptionPdf,
  serializeConsultation,
};
