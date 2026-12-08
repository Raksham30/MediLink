const express = require('express');
const multer = require('multer');
const { verifyToken, requireRole } = require('../middleware/auth');
const { uploadReportLimiter } = require('../middleware/rateLimiter');
const { getMaxFileSizeBytes } = require('../utils/pdfValidation');
const {
  uploadReport,
  listReports,
  listFamilyReports,
  getReportById,
  updateReportMetadata,
  deleteReport,
  previewReport,
  downloadReport,
} = require('../controllers/medicalReportController');
const { getReportShares } = require('../controllers/medicalReportShareController');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: getMaxFileSizeBytes(),
    files: 1,
  },
});

const handleUploadMiddleware = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        success: false,
        code: 413,
        message: 'Uploaded PDF exceeds maximum allowed file size.',
      });
    }
    return res.status(400).json({
      success: false,
      code: 400,
      message: err.message || 'File upload failed.',
    });
  });
};

router.use(verifyToken);

// Patient-only report management
router.get('/', requireRole('patient'), listReports);
router.post(
  '/',
  requireRole('patient'),
  uploadReportLimiter,
  handleUploadMiddleware,
  uploadReport
);
router.get('/family/:dependentId', requireRole('patient'), listFamilyReports);

// Preview & download support both patient (owner) and doctor (active share verified)
router.get('/:id/preview', requireRole('patient', 'doctor'), previewReport);
router.get('/:id/download', requireRole('patient', 'doctor'), downloadReport);

router.get('/:id/shares', requireRole('patient'), getReportShares);
router.get('/:id', requireRole('patient'), getReportById);
router.patch('/:id', requireRole('patient'), updateReportMetadata);
router.delete('/:id', requireRole('patient'), deleteReport);

module.exports = router;
