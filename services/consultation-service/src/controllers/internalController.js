const consultationService = require('../services/consultationService');

/**
 * POST /internal/consultations/initialize
 * Protected by verifyInternalService.
 * Idempotently creates or retrieves a DRAFT consultation for an eligible appointment.
 */
const initializeConsultationInternal = async (req, res, next) => {
  try {
    const {
      appointmentId,
      patientId,
      doctorId,
      hospitalId,
      categoryId,
      appointmentSnapshot,
    } = req.body || {};

    const consultation = await consultationService.initializeConsultation({
      appointmentId,
      patientId,
      doctorId,
      hospitalId,
      categoryId,
      appointmentSnapshot,
    });

    res.status(200).json({
      success: true,
      data: consultation,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  initializeConsultationInternal,
};
