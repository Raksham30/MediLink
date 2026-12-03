const express = require('express');
const {
  createAppointment,
  checkInAppointment,
  markAppointmentNoShow,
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
const { strictAuthenticate } = require('../middleware/auth');

const router = express.Router();

// ── Slot Availability & Temporary Hold Routes ────────────────
router.get('/slots', getAvailableSlots);
router.post('/slots/hold', strictAuthenticate, holdSlot);
router.post('/slots/hold/:holdId/checkout', strictAuthenticate, checkoutHold);
router.post('/slots/hold/:holdId/release', strictAuthenticate, releaseHold);
router.delete('/slots/hold/:holdId', strictAuthenticate, releaseHold);

// ── Notification System Integration ──────────────────────────
router.get('/events/cancellations', listCancellationEvents);

// ── Appointment Booking & Specific Filter Lookups ────────────
router.post('/', strictAuthenticate, createAppointment);
router.get('/doctor/:doctorId', getAppointmentsByDoctor);
router.get('/patient/:patientId', getAppointmentsByPatient);

// ── Appointment Lifecycle, Cancellation & Details ────────────
router.post('/:appointmentId/check-in', strictAuthenticate, checkInAppointment);
router.post('/:appointmentId/no-show', strictAuthenticate, markAppointmentNoShow);
router.post('/:id/cancel', strictAuthenticate, cancelAppointment);
router.patch('/:id/cancel', strictAuthenticate, cancelAppointment);
router.get('/:id/cancellation-event', getCancellationEvent);
router.get('/:id', getAppointmentById);

module.exports = router;
