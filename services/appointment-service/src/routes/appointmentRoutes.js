const express = require('express');
const {
  createAppointment,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
  cancelAppointment,
  getAppointmentById,
  getCancellationEvent,
  listCancellationEvents,
} = require('../controllers/appointmentController');
const {
  getAvailableSlots,
  holdSlot,
  checkoutHold,
  releaseHold,
} = require('../controllers/slotController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// ── Slot Availability & Temporary Hold Routes ────────────────
// Sub-routes must be registered before generic parameterized routes
router.get('/slots', getAvailableSlots);
router.post('/slots/hold', holdSlot);
router.post('/slots/hold/:holdId/checkout', checkoutHold);
router.post('/slots/hold/:holdId/release', releaseHold);
router.delete('/slots/hold/:holdId', releaseHold);

// ── Notification System Integration (Member 3) ──────────────
router.get('/events/cancellations', listCancellationEvents);

// ── Appointment Booking & Specific Filter Lookups ────────────
router.post('/', createAppointment);
router.get('/doctor/:doctorId', getAppointmentsByDoctor);
router.get('/patient/:patientId', getAppointmentsByPatient);

// ── Appointment Cancellation & Single Appointment Details ────
router.post('/:id/cancel', authenticate, cancelAppointment);
router.patch('/:id/cancel', authenticate, cancelAppointment);
router.get('/:id/cancellation-event', getCancellationEvent);
router.get('/:id', getAppointmentById);

module.exports = router;

