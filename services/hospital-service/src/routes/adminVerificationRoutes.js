const express = require('express');
const { verifyToken, requireRole } = require('../middleware/auth');
const {
  listDoctorVerifications,
  getDoctorVerificationById,
  streamVerificationDocument,
  approveDoctorVerification,
  rejectDoctorVerification,
  revokeDoctorVerification,
} = require('../controllers/adminVerificationController');

const router = express.Router();

router.use(verifyToken, requireRole('admin'));

router.get('/doctor-verifications', listDoctorVerifications);
router.get('/doctor-verifications/:id', getDoctorVerificationById);
router.get('/doctor-verifications/:id/documents/:docId', streamVerificationDocument);
router.post('/doctor-verifications/:id/approve', approveDoctorVerification);
router.post('/doctor-verifications/:id/reject', rejectDoctorVerification);
router.post('/doctor-verifications/:id/revoke', revokeDoctorVerification);

module.exports = router;
