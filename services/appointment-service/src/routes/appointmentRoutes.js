const express = require('express');
const {
  createAppointment,
  getAppointmentsByDoctor,
  getAppointmentsByPatient,
  cancelAppointment,
  rescheduleAppointment,
  completeAppointment,
  getAppointmentById,
  getCancellationEvent,
  listCancellationEvents,
  getAdminBookingAnalytics,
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
router.get('/events/cancellations', strictAuthenticate, listCancellationEvents);

// ── Admin Analytics ──────────────────────────────────────────
router.get('/admin/analytics', strictAuthenticate, getAdminBookingAnalytics);

// ── Appointment Booking & Specific Filter Lookups ────────────
router.post('/', strictAuthenticate, createAppointment);
router.get('/doctor/:doctorId', strictAuthenticate, getAppointmentsByDoctor);
router.get('/patient/:patientId', strictAuthenticate, getAppointmentsByPatient);

// ── Appointment Cancellation, Completion & Single Details ────
router.post('/:id/cancel', strictAuthenticate, cancelAppointment);
router.patch('/:id/cancel', strictAuthenticate, cancelAppointment);
router.post('/:id/reschedule', strictAuthenticate, rescheduleAppointment);
router.patch('/:id/reschedule', strictAuthenticate, rescheduleAppointment);
router.post('/:id/complete', strictAuthenticate, completeAppointment);
router.patch('/:id/complete', strictAuthenticate, completeAppointment);
router.get('/:id/cancellation-event', strictAuthenticate, getCancellationEvent);
router.get('/:id', strictAuthenticate, getAppointmentById);

module.exports = router;
