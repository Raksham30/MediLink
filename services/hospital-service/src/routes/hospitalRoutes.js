const express = require('express');
const {
  getAllHospitals,
  getPublicHospitals,
  getHospitalById,
  getHospitalByDoctorId,
  getHospitalsByAdminId,
  addDoctorToHospital,
  removeDoctorFromHospital,
  createHospital,
  updateHospitalPricing,
  updateCategoryPricing,
  updateDoctorPricing,
  getDoctorPricing,
} = require('../controllers/hospitalController');
const {
  discoverHospitals,
  updateHospitalLocation,
} = require('../controllers/discoveryController');
const { verifyToken, requireRole } = require('../middleware/auth');
const { publicReviewLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ── Routes ──────────────────────────────────────────────────
// Note: Specific lookup sub-routes MUST be defined before /:id
router.get('/', getAllHospitals);
router.post('/', verifyToken, requireRole('admin'), createHospital);
router.get('/public', getPublicHospitals);
router.get('/discover', publicReviewLimiter, discoverHospitals);
router.get('/by-doctor/:doctorId', getHospitalByDoctorId);
router.get('/by-admin/:adminId', getHospitalsByAdminId);

// ── Admin Location Editing (Own Hospital Only) ──────────────
router.patch('/:hospitalId/location', verifyToken, requireRole('admin'), updateHospitalLocation);

// ── Hierarchical Pricing Routes ─────────────────────────────
router.patch('/:hospitalId/pricing', verifyToken, requireRole('admin'), updateHospitalPricing);
router.patch(
  '/:hospitalId/categories/:categoryId/pricing',
  verifyToken,
  requireRole('admin'),
  updateCategoryPricing
);
router.patch(
  '/:hospitalId/categories/:categoryId/doctors/:doctorId/pricing',
  verifyToken,
  requireRole('admin'),
  updateDoctorPricing
);
router.patch(
  '/:hospitalId/doctors/:doctorId/pricing',
  verifyToken,
  requireRole('admin'),
  updateDoctorPricing
);
router.get(
  '/:hospitalId/categories/:categoryId/doctors/:doctorId/pricing',
  getDoctorPricing
);
router.get('/:hospitalId/doctors/:doctorId/pricing', getDoctorPricing);

router.get('/:id', getHospitalById);

// ── Doctor Assignment Management ────────────────────────────
router.post('/:hospitalId/doctors', verifyToken, requireRole('admin'), addDoctorToHospital);
router.delete('/:hospitalId/doctors/:doctorId', verifyToken, requireRole('admin'), removeDoctorFromHospital);

module.exports = router;
