const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const notificationService = require('../services/notificationService');

/**
 * GET /api/notifications
 * GET /api/notifications/recipient/:recipientId
 * Fetches notifications for a recipient with unread counts.
 */
const getNotifications = async (req, res, next) => {
  try {
    const requestedRecipientId = req.params.recipientId || req.query.recipientId;
    if (
      requestedRecipientId &&
      req.user?.role !== 'admin' &&
      String(requestedRecipientId) !== String(req.user?.userId)
    ) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to view another user’s notifications.',
      });
    }

    const recipientId = requestedRecipientId || req.user?.userId;

    if (!recipientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'recipientId is required',
      });
    }

    const unreadOnly = req.query.unreadOnly === 'true';
    const type = req.query.type;
    const limit = parseInt(req.query.limit, 10) || 50;

    const result = await notificationService.getNotificationsForRecipient({
      recipientId,
      unreadOnly,
      type,
      limit,
    });

    res.status(200).json({
      success: true,
      count: result.count,
      unreadCount: result.unreadCount,
      data: result.data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read.
 */
const markAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;
    const recipientId = req.user?.userId;

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid notification ID format',
      });
    }

    const updated = await notificationService.markNotificationAsRead(id, recipientId);

    if (!updated) {
      return res.status(404).json({
        success: false,
        code: 404,
        message: 'Notification not found or access denied',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Notification marked as read',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/notifications/recipient/:recipientId/read-all
 * PATCH /api/notifications/read-all
 * Marks all notifications for a recipient as read.
 */
const markAllAsRead = async (req, res, next) => {
  try {
    const requestedRecipientId = req.params.recipientId || req.body?.recipientId;
    if (
      requestedRecipientId &&
      req.user?.role !== 'admin' &&
      String(requestedRecipientId) !== String(req.user?.userId)
    ) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to modify another user’s notifications.',
      });
    }

    const recipientId = requestedRecipientId || req.user?.userId;

    if (!recipientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'recipientId is required',
      });
    }

    const modifiedCount = await notificationService.markAllNotificationsAsRead(recipientId);

    res.status(200).json({
      success: true,
      message: `Marked ${modifiedCount} notifications as read`,
      modifiedCount,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/notifications/reminders/process
 * Triggers processing of upcoming appointment reminders.
 * Can be called by background cron jobs or test suites.
 */
const triggerReminderScan = async (req, res, next) => {
  try {
    const windowHours = parseFloat(req.body?.windowHours || req.query.windowHours || 24);
    const referenceTime = req.body?.referenceTime
      ? new Date(req.body.referenceTime)
      : new Date();

    const summary = await notificationService.processUpcomingReminders({
      windowHours,
      referenceTime,
    });

    res.status(200).json({
      success: true,
      message: 'Appointment reminder scan completed successfully',
      data: summary,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/notifications/appointment/:appointmentId
 * Retrieves all notification audit records for a given appointment.
 */
const getAppointmentNotifications = async (req, res, next) => {
  try {
    const { appointmentId } = req.params;

    if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointment ID format',
      });
    }

    const filter = { appointmentId };
    if (req.user?.role !== 'admin') {
      filter.recipientId = String(req.user?.userId);
    }
    const notifications = await Notification.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      success: true,
      count: notifications.length,
      data: notifications,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/notifications/recipient/:recipientId
 * DELETE /api/notifications
 * Clears all notifications for a recipient.
 */
const clearAllNotifications = async (req, res, next) => {
  try {
    const requestedRecipientId = req.params.recipientId || req.body?.recipientId;
    if (
      requestedRecipientId &&
      req.user?.role !== 'admin' &&
      String(requestedRecipientId) !== String(req.user?.userId)
    ) {
      return res.status(403).json({
        success: false,
        code: 403,
        message: 'Forbidden: You are not authorized to clear another user’s notifications.',
      });
    }

    const recipientId = requestedRecipientId || req.user?.userId;

    if (!recipientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'recipientId is required',
      });
    }

    const deletedCount = await notificationService.clearAllNotificationsForRecipient(recipientId);

    res.status(200).json({
      success: true,
      message: `Cleared ${deletedCount} notifications`,
      deletedCount,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getNotifications,
  markAsRead,
  markAllAsRead,
  clearAllNotifications,
  triggerReminderScan,
  getAppointmentNotifications,
};
