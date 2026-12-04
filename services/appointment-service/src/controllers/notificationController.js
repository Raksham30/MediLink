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
    const recipientId =
      req.params.recipientId ||
      req.query.recipientId ||
      req.user?.userId ||
      req.headers['x-user-id'];

    if (!recipientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'recipientId is required (via route parameter, query, or auth token)',
      });
    }

    const unreadOnly = req.query.unreadOnly === 'true';
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const limit = parseInt(req.query.limit, 10) || 50;

    const result = await notificationService.getNotificationsForRecipient({
      recipientId,
      unreadOnly,
      type,
      limit,
      includeReviewRequests: req.user?.userId === recipientId,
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
    const recipientId = req.user?.userId || req.headers['x-user-id'];

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid notification ID format',
      });
    }

    const updated = await notificationService.markNotificationAsRead(id, recipientId, Boolean(req.user));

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
    const recipientId =
      req.params.recipientId ||
      req.body?.recipientId ||
      req.user?.userId ||
      req.headers['x-user-id'];

    if (!recipientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'recipientId is required',
      });
    }

    const modifiedCount = await notificationService.markAllNotificationsAsRead(recipientId, req.user?.userId === recipientId);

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

    const notifications = await Notification.find({ appointmentId, type: { $ne: 'REVIEW_REQUEST' } })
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
    const recipientId =
      req.params.recipientId ||
      req.body?.recipientId ||
      req.user?.userId ||
      req.headers['x-user-id'];

    if (!recipientId) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'recipientId is required',
      });
    }

    const deletedCount = await notificationService.clearAllNotificationsForRecipient(recipientId, req.user?.userId === recipientId);

    res.status(200).json({
      success: true,
      message: `Cleared ${deletedCount} notifications`,
      deletedCount,
    });
  } catch (error) {
    next(error);
  }
};

const createInternalNotification = async (req, res, next) => {
  try {
    const {
      recipientId,
      recipientRole = 'patient',
      appointmentId,
      type,
      title,
      message,
      details = {},
      deduplicationKey,
    } = req.body || {};

    if (!recipientId || !appointmentId || !type || !title || !message || !deduplicationKey) {
      return res.status(400).json({
        success: false,
        code: 400,
        message:
          'recipientId, appointmentId, type, title, message, and deduplicationKey are required.',
      });
    }

    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      return res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid appointmentId format.',
      });
    }

    const { notification, isDuplicate } = await notificationService.createOrGetNotification({
      recipientId: String(recipientId),
      recipientRole,
      appointmentId,
      type,
      title,
      message,
      details,
      deduplicationKey: String(deduplicationKey),
    });

    if (!isDuplicate) {
      await notificationService.deliverNotification(notification);
    }

    return res.status(isDuplicate ? 200 : 201).json({
      success: true,
      isDuplicate,
      data: notification,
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
  createInternalNotification,
};
