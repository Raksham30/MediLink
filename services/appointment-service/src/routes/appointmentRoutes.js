const express = require('express');
const {
  createAppointment,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
} = require('../controllers/appointmentController');
const {
  getAvailableSlots,
  holdSlot,
  checkoutHold,
  releaseHold,
} = require('../controllers/slotController');

const router = express.Router();

// ── Slot Availability & Temporary Hold Routes ────────────────
// Sub-routes must be registered before generic parameterized routes
router.get('/slots', getAvailableSlots);
router.post('/slots/hold', holdSlot);
router.post('/slots/hold/:holdId/checkout', checkoutHold);
router.post('/slots/hold/:holdId/release', releaseHold);
router.delete('/slots/hold/:holdId', releaseHold);

// ── Appointment Booking & Lookup Routes ──────────────────────
router.post('/', createAppointment);
router.get('/doctor/:doctorId', getAppointmentsByDoctor);
router.get('/patient/:patientId', getAppointmentsByPatient);

module.exports = router;
