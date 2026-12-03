const mongoose = require('mongoose');
const Consultation = require('../models/Consultation');
const consultationService = require('../services/consultationService');
const pdfService = require('../services/pdfService');
const { AppError } = require('../middleware/errorHandler');

/**
 * GET /api/consultations/appointment/:appointmentId
 * Doctor-only: fetch consultation record for an assigned appointment.
 */
const getByAppointment = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;
    const consultation = await consultationService.getConsultationByAppointmentForDoctor({
      appointmentId,
      doctorId: req.user.userId,
    });

    res.status(200).json({
      success: true,
      data: consultation,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/:consultationId
 * Doctor-only: fetch consultation record by ID.
 */
const getById = async (req, res, next) => {
  try {
    const { consultationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(consultationId)) {
      return next(new AppError('Invalid consultation ID format.', 400));
    }

    const consultation = await consultationService.getConsultationByIdForDoctor({
      consultationId,
      doctorId: req.user.userId,
    });

    res.status(200).json({
      success: true,
      data: consultation,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/consultations/:consultationId/draft
 * Doctor-only: save draft clinical notes with optimistic concurrency control.
 */
const saveDraft = async (req, res, next) => {
  try {
    const { consultationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(consultationId)) {
      return next(new AppError('Invalid consultation ID format.', 400));
    }

    const { version, ...payload } = req.body || {};
    const updated = await consultationService.saveDraft({
      consultationId,
      doctorId: req.user.userId,
      payload,
      expectedVersion: version,
    });

    res.status(200).json({
      success: true,
      message: 'Consultation draft saved.',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/consultations/:consultationId/complete
 * Doctor-only: validates, finalizes, syncs appointment COMPLETED, publishes record,
 * schedules follow-up reminder (if enabled), and dispatches notification.
 */
const completeConsultation = async (req, res, next) => {
  try {
    const { consultationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(consultationId)) {
      return next(new AppError('Invalid consultation ID format.', 400));
    }

    const payload = req.body && Object.keys(req.body).length > 0 ? req.body : null;
    const result = await consultationService.completeConsultation({
      consultationId,
      doctorId: req.user.userId,
      payload,
    });

    res.status(200).json({
      success: true,
      alreadyCompleted: result.alreadyCompleted,
      pendingSync: result.pendingSync,
      message: result.pendingSync
        ? 'Clinical record saved and finalizing. Appointment completion sync will retry automatically.'
        : 'Consultation completed and medical record published.',
      data: result.consultation,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/consultations/:consultationId/amendments
 * Doctor-only: controlled amendment of a completed consultation record.
 */
const amendConsultation = async (req, res, next) => {
  try {
    const { consultationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(consultationId)) {
      return next(new AppError('Invalid consultation ID format.', 400));
    }

    const { reason, ...updates } = req.body || {};
    const amended = await consultationService.amendConsultation({
      consultationId,
      doctorId: req.user.userId,
      reason,
      updates,
    });

    res.status(200).json({
      success: true,
      message: 'Consultation record amended successfully.',
      data: amended,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/patient/me
 * Patient-only: list published medical records belonging to authenticated patient.
 */
const getMyMedicalRecords = async (req, res, next) => {
  try {
    const { page, limit, search, category, fromDate, toDate } = req.query;
    const result = await consultationService.getPatientMedicalRecords({
      patientId: req.user.userId,
      page,
      limit,
      search,
      category,
      fromDate,
      toDate,
    });

    res.status(200).json({
      success: true,
      count: result.records.length,
      total: result.total,
      page: result.page,
      pages: result.pages,
      summary: result.summary,
      data: result.records,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/patient/me/:consultationId
 * Patient-only: get single published medical record belonging to authenticated patient.
 */
const getMyMedicalRecordById = async (req, res, next) => {
  try {
    const { consultationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(consultationId)) {
      return next(new AppError('Invalid consultation ID format.', 400));
    }

    const record = await consultationService.getPatientMedicalRecordById({
      consultationId,
      patientId: req.user.userId,
    });

    res.status(200).json({
      success: true,
      data: record,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/consultations/:consultationId/prescription/pdf
 * Patient (owner, published only) or Doctor (assigned, completed only):
 * streams a private A4 PDF prescription document.
 */
const downloadPrescriptionPdf = async (req, res, next) => {
  try {
    const { consultationId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(consultationId)) {
      return next(new AppError('Invalid consultation ID format.', 400));
    }

    const consultation = await Consultation.findById(consultationId).lean();
    if (!consultation) {
      return next(new AppError('Consultation record not found.', 404));
    }

    const isOwningPatient =
      req.user.role === 'patient' &&
      String(consultation.patientId) === String(req.user.userId);
    const isAssignedDoctor =
      req.user.role === 'doctor' &&
      String(consultation.doctorId) === String(req.user.userId);

    if (!isOwningPatient && !isAssignedDoctor) {
      return next(
        new AppError('Forbidden: You are not authorized to download this prescription.', 403)
      );
    }

    if (consultation.status !== 'COMPLETED' || !consultation.publishedAt) {
      return next(
        new AppError(
          'Prescription PDF is only available after the consultation is completed and published.',
          403,
          'RECORD_NOT_PUBLISHED'
        )
      );
    }

    const pdfBuffer = await pdfService.generatePrescriptionPdf(consultation);

    await consultationService.recordAudit({
      consultationId: consultation._id,
      appointmentId: consultation.appointmentId,
      actorId: req.user.userId,
      actorRole: req.user.role,
      action: 'PDF_DOWNLOADED',
      version: consultation.version,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="MediLink-Prescription-${consultation._id}.pdf"`
    );
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.status(200).send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getByAppointment,
  getById,
  saveDraft,
  completeConsultation,
  amendConsultation,
  getMyMedicalRecords,
  getMyMedicalRecordById,
  downloadPrescriptionPdf,
};
