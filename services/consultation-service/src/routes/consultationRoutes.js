const express = require('express');
const {
  getByAppointment,
  getById,
  saveDraft,
  completeConsultation,
  amendConsultation,
  getMyMedicalRecords,
  getMyMedicalRecordById,
  downloadPrescriptionPdf,
} = require('../controllers/consultationController');
const { authenticate, requireRole } = require('../middleware/auth');
const { consultationLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.use(authenticate);
router.use(consultationLimiter);

// Patient medical record routes (registered before :consultationId!)
router.get('/patient/me', requireRole('patient'), getMyMedicalRecords);
router.get('/patient/me/:consultationId', requireRole('patient'), getMyMedicalRecordById);

// Prescription PDF download (authorized patient or assigned doctor)
router.get(
  '/:consultationId/prescription/pdf',
  requireRole('patient', 'doctor'),
  downloadPrescriptionPdf
);

// Doctor consultation routes
router.get('/appointment/:appointmentId', requireRole('doctor'), getByAppointment);
router.get('/:consultationId', requireRole('doctor'), getById);
router.patch('/:consultationId/draft', requireRole('doctor'), saveDraft);
router.post('/:consultationId/complete', requireRole('doctor'), completeConsultation);
router.post('/:consultationId/amendments', requireRole('doctor'), amendConsultation);

module.exports = router;
