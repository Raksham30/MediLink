const express = require('express');
const {
  getAllHospitals,
  getHospitalById,
  getHospitalByDoctorId,
} = require('../controllers/hospitalController');

const router = express.Router();

// ── Routes ──────────────────────────────────────────────────
// Note: /by-doctor/:doctorId MUST be defined before /:id
router.get('/', getAllHospitals);
router.get('/by-doctor/:doctorId', getHospitalByDoctorId);
router.get('/:id', getHospitalById);

module.exports = router;
