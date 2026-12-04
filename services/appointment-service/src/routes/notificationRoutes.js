const express = require('express');
const {
  getNotifications,
  markAsRead,
  markAllAsRead,
  clearAllNotifications,
  triggerReminderScan,
  getAppointmentNotifications,
} = require('../controllers/notificationController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

// ── Reminder Processing (cron/worker/admin trigger) ───────────
router.post('/reminders/process', triggerReminderScan);

// ── Notification Read State Updates ───────────────────────────
router.patch('/read-all', authenticate, markAllAsRead);
router.patch('/recipient/:recipientId/read-all', markAllAsRead);
router.delete('/recipient/:recipientId', clearAllNotifications);
router.delete('/', authenticate, clearAllNotifications);
router.patch('/me/:id/read', authenticate, markAsRead);
router.patch('/:id/read', markAsRead);

// ── Appointment Audit ─────────────────────────────────────────
router.get('/appointment/:appointmentId', getAppointmentNotifications);

// ── Notifications Retrieval ───────────────────────────────────
router.get('/recipient/:recipientId', getNotifications);
router.get('/', authenticate, getNotifications);

module.exports = router;
