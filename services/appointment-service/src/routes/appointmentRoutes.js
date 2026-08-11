const express = require('express');
const {
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
} = require('../controllers/appointmentController');

const router = express.Router();

// ── Routes ──────────────────────────────────────────────────
router.get('/doctor/:doctorId', getAppointmentsByDoctor);
router.get('/patient/:patientId', getAppointmentsByPatient);

module.exports = router;
