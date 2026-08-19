const express = require('express');
const {
  getAllHospitals,
  getPublicHospitals,
  getHospitalById,
  getHospitalByDoctorId,
  getHospitalsByAdminId,
  addDoctorToHospital,
  removeDoctorFromHospital,
} = require('../controllers/hospitalController');

const router = express.Router();

// ── Routes ──────────────────────────────────────────────────
// Note: Specific lookup sub-routes MUST be defined before /:id
router.get('/', getAllHospitals);
router.get('/public', getPublicHospitals);
router.get('/by-doctor/:doctorId', getHospitalByDoctorId);
router.get('/by-admin/:adminId', getHospitalsByAdminId);
router.get('/:id', getHospitalById);

// ── Doctor Assignment Management ────────────────────────────
router.post('/:hospitalId/doctors', addDoctorToHospital);
router.delete('/:hospitalId/doctors/:doctorId', removeDoctorFromHospital);

module.exports = router;
