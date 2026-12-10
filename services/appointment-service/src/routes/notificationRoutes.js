const express = require('express');
const {
  getNotifications,
  markAsRead,
  markAllAsRead,
  clearAllNotifications,
  triggerReminderScan,
  getAppointmentNotifications,
} = require('../controllers/notificationController');
const { strictAuthenticate } = require('../middleware/auth');

const router = express.Router();

// ── Reminder Processing (admin-only trigger) ──────────────────
router.post('/reminders/process', strictAuthenticate, (req, res, next) => {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({
      success: false,
      code: 403,
      message: 'Forbidden: Admin privileges required to trigger reminder scans.',
    });
  }
  return next();
}, triggerReminderScan);

// ── Notification Read State Updates ───────────────────────────
router.patch('/read-all', strictAuthenticate, markAllAsRead);
router.patch('/recipient/:recipientId/read-all', strictAuthenticate, markAllAsRead);
router.delete('/recipient/:recipientId', strictAuthenticate, clearAllNotifications);
router.delete('/', strictAuthenticate, clearAllNotifications);
router.patch('/:id/read', strictAuthenticate, markAsRead);

// ── Appointment Audit ─────────────────────────────────────────
router.get('/appointment/:appointmentId', strictAuthenticate, getAppointmentNotifications);

// ── Notifications Retrieval ───────────────────────────────────
router.get('/recipient/:recipientId', strictAuthenticate, getNotifications);
router.get('/', strictAuthenticate, getNotifications);

module.exports = router;
