const express = require('express');
const multer = require('multer');
const { verifyToken, requireRole } = require('../middleware/auth');
const { getMaxFileSizeBytes } = require('../utils/pdfValidation');
const {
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
} = require('../controllers/consultationController');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: getMaxFileSizeBytes(), files: 1 },
});

router.use(verifyToken);

// Patient record routes
router.get('/me', requireRole('patient'), getMyConsultations);
router.get('/family/:dependentId', requireRole('patient'), getFamilyConsultations);

// Doctor consultation workspace routes
router.get('/appointment/:appointmentId', requireRole('doctor'), getOrCreateByAppointment);
router.put('/appointment/:appointmentId/draft', requireRole('doctor'), saveDraft);
router.post('/:id/complete', requireRole('doctor'), completeConsultation);
router.post('/:id/amend', requireRole('doctor'), amendConsultation);
router.get('/:id/shared-reports', requireRole('doctor'), getSharedReports);

router.get('/:id/attachments', requireRole('doctor'), listAttachments);
router.post(
  '/:id/attachments',
  requireRole('doctor'),
  upload.single('file'),
  uploadAttachment
);
router.delete(
  '/:id/attachments/:reportId',
  requireRole('doctor'),
  deleteDraftAttachment
);

router.get('/:id/prescription-pdf', requireRole('patient', 'doctor'), getPrescriptionPdf);

module.exports = router;
