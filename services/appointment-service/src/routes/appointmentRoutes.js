const express = require('express');
const {
  createAppointment,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
} = require('../controllers/appointmentController');

const router = express.Router();

// ── Routes ──────────────────────────────────────────────────
// Note: Specific lookup sub-routes MUST be defined before /:id-style routes
router.post('/', createAppointment);
router.get('/doctor/:doctorId', getAppointmentsByDoctor);
router.get('/patient/:patientId', getAppointmentsByPatient);

module.exports = router;
