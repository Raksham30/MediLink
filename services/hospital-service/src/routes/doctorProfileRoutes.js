const express = require('express');
const multer = require('multer');
const { verifyToken, requireRole } = require('../middleware/auth');
const { getMaxDocBytes } = require('../storage/verificationGridfsStorage');
const {
  getMyDoctorProfile,
  updateMyDoctorProfile,
  submitDoctorVerification,
  getMyVerificationStatus,
} = require('../controllers/doctorProfileController');

const router = express.Router();

const maxDocs = Math.min(10, Math.max(1, Number(process.env.MAX_VERIFICATION_DOCS || 5)));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: getMaxDocBytes(),
    files: maxDocs,
  },
});

const handleDocUpload = (req, res, next) => {
  upload.array('documents', maxDocs)(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `Verification document exceeds maximum size of ${process.env.MAX_VERIFICATION_DOC_SIZE_MB || 5} MB.`,
        });
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return res.status(400).json({
          success: false,
          code: 400,
          message: `You can upload at most ${maxDocs} verification documents at once.`,
        });
      }
      return res.status(400).json({ success: false, code: 400, message: err.message });
    }
    if (err) {
      return res.status(400).json({ success: false, code: 400, message: err.message || 'Upload failed.' });
    }
    return next();
  });
};

router.get('/me/profile', verifyToken, requireRole('doctor'), getMyDoctorProfile);
router.patch('/me/profile', verifyToken, requireRole('doctor'), updateMyDoctorProfile);
router.post('/me/verification', verifyToken, requireRole('doctor'), handleDocUpload, submitDoctorVerification);
router.get('/me/verification', verifyToken, requireRole('doctor'), getMyVerificationStatus);

module.exports = router;
