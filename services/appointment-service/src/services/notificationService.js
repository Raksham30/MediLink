const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const Appointment = require('../models/Appointment');

/**
 * Format appointment date/time for user-facing notifications.
 */
const formatSlotDisplay = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return String(date);
  return d.toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'UTC',
  });
};

/**
 * Idempotently creates or returns an existing notification using its deduplication key.
 * Prevents duplicates when requests or background jobs are retried.
 */
const createOrGetNotification = async (notificationData) => {
  try {
    const notification = await Notification.create(notificationData);
    return { notification, isDuplicate: false };
  } catch (err) {
    if (err.code === 11000) {
      // Duplicate key error — return existing record safely
      const existing = await Notification.findOne({
        deduplicationKey: notificationData.deduplicationKey,
      });
      return { notification: existing, isDuplicate: true };
    }
    throw err;
  }
};

/**
 * Delivers a notification across configured channels (inApp, email, sms).
 * Failures are isolated and recorded without throwing uncaught exceptions.
 */
const deliverNotification = async (notification) => {
  if (!notification) return null;

  try {
    // In-App channel is automatically delivered via persistence
    notification.deliveryChannels.inApp.status = 'delivered';
    notification.deliveryChannels.inApp.deliveredAt = new Date();

    // Simulated email channel (recorded with delivery receipts)
    if (process.env.EMAIL_DELIVERY_DISABLED === 'true') {
      notification.deliveryChannels.email.status = 'disabled';
    } else {
      notification.deliveryChannels.email.status = 'simulated_delivered';
      notification.deliveryChannels.email.sentAt = new Date();
    }

    // Simulated SMS channel (recorded with delivery receipts)
    if (process.env.SMS_DELIVERY_DISABLED === 'true') {
      notification.deliveryChannels.sms.status = 'disabled';
    } else {
      notification.deliveryChannels.sms.status = 'simulated_delivered';
      notification.deliveryChannels.sms.sentAt = new Date();
    }

    await notification.save();
    return notification;
  } catch (deliveryError) {
    console.error(
      `[Notification] Delivery channel error for ${notification._id}:`,
      deliveryError.message
    );
    // Persist failure status without throwing
    try {
      notification.deliveryChannels.inApp.status = 'failed';
      await notification.save();
    } catch {
      // ignore secondary save failure
    }
    return notification;
  }
};

/**
 * Task 1 & 2: Notify Patient and Doctor when a booking is successfully confirmed.
 *
 * MUST only be invoked AFTER the appointment is successfully persisted in DB.
 */
const sendBookingNotifications = async ({ appointment }) => {
  if (!appointment || !appointment._id) {
    throw new Error('Valid persisted appointment is required for booking notifications');
  }

  const appointmentId = appointment._id;
  const formattedDate = formatSlotDisplay(appointment.date);
  const patientName = appointment.patientName || 'Patient';
  const issueDescription = appointment.issueDescription || '';

  const results = {
    patientNotification: null,
    doctorNotification: null,
  };

  // 1. Patient Booking Confirmation Notification
  try {
    const patientData = {
      recipientId: String(appointment.patientId),
      recipientRole: 'patient',
      appointmentId,
      type: 'BOOKING_CONFIRMED',
      title: 'Appointment Confirmed',
      message: `Your appointment on ${formattedDate} has been successfully confirmed.`,
      details: {
        patientId: String(appointment.patientId),
        patientName,
        doctorId: String(appointment.doctorId),
        hospitalId: String(appointment.hospitalId),
        appointmentDate: appointment.date,
        formattedDate,
        issueDescription,
      },
      deduplicationKey: `booking_patient_${appointmentId}`,
    };

    const { notification: pNotif } = await createOrGetNotification(patientData);
    await deliverNotification(pNotif);
    results.patientNotification = pNotif;
  } catch (err) {
    console.error('[Notification] Error creating patient booking notification:', err.message);
  }

  // 2. Doctor New Booking Alert Notification
  try {
    const doctorData = {
      recipientId: String(appointment.doctorId),
      recipientRole: 'doctor',
      appointmentId,
      type: 'NEW_APPOINTMENT_BOOKED',
      title: 'New Appointment Booked',
      message: `New appointment scheduled with ${patientName} on ${formattedDate}.${
        issueDescription ? ` Issue: ${issueDescription}` : ''
      }`,
      details: {
        patientId: String(appointment.patientId),
        patientName,
        doctorId: String(appointment.doctorId),
        hospitalId: String(appointment.hospitalId),
        appointmentDate: appointment.date,
        formattedDate,
        issueDescription,
      },
      deduplicationKey: `booking_doctor_${appointmentId}`,
    };

    const { notification: dNotif } = await createOrGetNotification(doctorData);
    await deliverNotification(dNotif);
    results.doctorNotification = dNotif;
  } catch (err) {
    console.error('[Notification] Error creating doctor booking notification:', err.message);
  }

  return results;
};

/**
 * Task 3, 4, 5: Cancellation notifications with reason.
 * - When Patient cancels -> notify Doctor with reason.
 * - When Doctor cancels -> notify Patient with reason.
 * - Includes cancellationReason and relevant appointment details.
 * - Suppresses any pending reminders for this appointment.
 *
 * MUST only be invoked AFTER the cancellation is successfully persisted.
 */
const sendCancellationNotifications = async ({ appointment, cancellationEvent }) => {
  if (!appointment || !appointment._id) {
    throw new Error('Valid cancelled appointment is required for cancellation notifications');
  }

  const appointmentId = appointment._id;
  const formattedDate =
    cancellationEvent?.formattedAppointmentDate || formatSlotDisplay(appointment.date);
  const reason =
    appointment.cancellationReason ||
    cancellationEvent?.reason ||
    cancellationEvent?.cancellationReason ||
    'No reason specified';
  const cancellingRole =
    appointment.cancelledByRole || cancellationEvent?.cancelledByRole || 'patient';
  const cancelledBy =
    appointment.cancelledBy || cancellationEvent?.cancelledBy || 'unknown';
  const patientName =
    appointment.patientName || cancellationEvent?.patientName || 'Patient';

  // Task 7: Ensure cancelled appointments do not receive subsequent appointment reminders
  try {
    await Notification.updateMany(
      { appointmentId, type: 'APPOINTMENT_REMINDER' },
      { $set: { suppressed: true } }
    );
  } catch (suppressErr) {
    console.error('[Notification] Error suppressing pending reminders:', suppressErr.message);
  }

  const createdNotifications = [];

  const baseDetails = {
    patientId: String(appointment.patientId),
    patientName,
    doctorId: String(appointment.doctorId),
    hospitalId: String(appointment.hospitalId),
    appointmentDate: appointment.date,
    formattedDate,
    cancellationReason: reason,
    cancelledBy: String(cancelledBy),
    cancelledByRole: cancellingRole,
    cancelledAt: appointment.cancelledAt || new Date(),
  };

  // Determine recipients and messages based on initiator
  if (cancellingRole === 'patient') {
    // 1. Notify Doctor about Patient cancellation (Task 3 & 5)
    try {
      const doctorData = {
        recipientId: String(appointment.doctorId),
        recipientRole: 'doctor',
        appointmentId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancelled by Patient',
        message: `Appointment with ${patientName} on ${formattedDate} was cancelled by the patient. Reason: "${reason}"`,
        details: baseDetails,
        deduplicationKey: `cancel_doctor_${appointmentId}`,
      };
      const { notification: dNotif } = await createOrGetNotification(doctorData);
      await deliverNotification(dNotif);
      createdNotifications.push(dNotif);
    } catch (err) {
      console.error('[Notification] Error creating doctor cancellation notification:', err.message);
    }

    // 2. Cancellation Confirmation for Patient
    try {
      const patientData = {
        recipientId: String(appointment.patientId),
        recipientRole: 'patient',
        appointmentId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancellation Confirmed',
        message: `Your appointment scheduled for ${formattedDate} has been cancelled. Reason: "${reason}"`,
        details: baseDetails,
        deduplicationKey: `cancel_patient_${appointmentId}`,
      };
      const { notification: pNotif } = await createOrGetNotification(patientData);
      await deliverNotification(pNotif);
      createdNotifications.push(pNotif);
    } catch (err) {
      console.error('[Notification] Error creating patient cancellation confirmation:', err.message);
    }
  } else if (cancellingRole === 'doctor') {
    // 1. Notify Patient about Doctor cancellation (Task 4 & 5)
    try {
      const patientData = {
        recipientId: String(appointment.patientId),
        recipientRole: 'patient',
        appointmentId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancelled by Doctor',
        message: `Your appointment scheduled for ${formattedDate} was cancelled by the doctor. Reason: "${reason}"`,
        details: baseDetails,
        deduplicationKey: `cancel_patient_${appointmentId}`,
      };
      const { notification: pNotif } = await createOrGetNotification(patientData);
      await deliverNotification(pNotif);
      createdNotifications.push(pNotif);
    } catch (err) {
      console.error('[Notification] Error creating patient cancellation notification:', err.message);
    }

    // 2. Doctor Cancellation Receipt
    try {
      const doctorData = {
        recipientId: String(appointment.doctorId),
        recipientRole: 'doctor',
        appointmentId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancellation Processed',
        message: `Appointment with ${patientName} on ${formattedDate} was cancelled by you. Reason: "${reason}"`,
        details: baseDetails,
        deduplicationKey: `cancel_doctor_${appointmentId}`,
      };
      const { notification: dNotif } = await createOrGetNotification(doctorData);
      await deliverNotification(dNotif);
      createdNotifications.push(dNotif);
    } catch (err) {
      console.error('[Notification] Error creating doctor cancellation receipt:', err.message);
    }
  } else {
    // Admin cancellation -> notify both
    try {
      const pData = {
        recipientId: String(appointment.patientId),
        recipientRole: 'patient',
        appointmentId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancelled by Administration',
        message: `Your appointment scheduled for ${formattedDate} was cancelled by administration. Reason: "${reason}"`,
        details: baseDetails,
        deduplicationKey: `cancel_patient_${appointmentId}`,
      };
      const { notification: pNotif } = await createOrGetNotification(pData);
      await deliverNotification(pNotif);
      createdNotifications.push(pNotif);

      const dData = {
        recipientId: String(appointment.doctorId),
        recipientRole: 'doctor',
        appointmentId,
        type: 'APPOINTMENT_CANCELLED',
        title: 'Appointment Cancelled by Administration',
        message: `Appointment with ${patientName} on ${formattedDate} was cancelled by administration. Reason: "${reason}"`,
        details: baseDetails,
        deduplicationKey: `cancel_doctor_${appointmentId}`,
      };
      const { notification: dNotif } = await createOrGetNotification(dData);
      await deliverNotification(dNotif);
      createdNotifications.push(dNotif);
    } catch (err) {
      console.error('[Notification] Error creating admin cancellation notifications:', err.message);
    }
  }

  return createdNotifications;
};

/**
 * Task 6 & 7: Appointment reminders for confirmed appointments.
 *
 * Scans upcoming appointments within the reminder window (default 24h).
 * Strictly filters by `status: 'scheduled'` to guarantee cancelled appointments
 * never receive reminders.
 * Uses deterministic deduplicationKey to prevent duplicate reminders on retries.
 */
const processUpcomingReminders = async ({
  windowHours = 24,
  referenceTime = new Date(),
} = {}) => {
  const refTime = referenceTime instanceof Date ? referenceTime : new Date(referenceTime);
  const windowEnd = new Date(refTime.getTime() + windowHours * 60 * 60 * 1000);

  // STRICT REQUIREMENT: Only confirmed 'scheduled' appointments.
  // Status 'cancelled' and 'completed' are unconditionally excluded.
  const upcomingAppointments = await Appointment.find({
    status: 'scheduled',
    date: {
      $gt: refTime,
      $lte: windowEnd,
    },
  });

  const summary = {
    windowHours,
    referenceTime: refTime,
    appointmentsFound: upcomingAppointments.length,
    remindersCreated: 0,
    duplicatesSkipped: 0,
    notifications: [],
  };

  for (const appt of upcomingAppointments) {
    // Secondary safety check for race condition
    if (appt.status !== 'scheduled') {
      continue;
    }

    const formattedDate = formatSlotDisplay(appt.date);
    const patientName = appt.patientName || 'Patient';

    // 1. Patient Reminder
    try {
      const patientReminderData = {
        recipientId: String(appt.patientId),
        recipientRole: 'patient',
        appointmentId: appt._id,
        type: 'APPOINTMENT_REMINDER',
        title: 'Appointment Reminder',
        message: `Reminder: You have an upcoming appointment scheduled for ${formattedDate}.${
          appt.issueDescription ? ` Reason: ${appt.issueDescription}` : ''
        }`,
        details: {
          patientId: String(appt.patientId),
          patientName,
          doctorId: String(appt.doctorId),
          hospitalId: String(appt.hospitalId),
          appointmentDate: appt.date,
          formattedDate,
          issueDescription: appt.issueDescription,
          reminderWindowHours: windowHours,
        },
        deduplicationKey: `reminder_${windowHours}h_patient_${appt._id}`,
      };

      const { notification, isDuplicate } = await createOrGetNotification(patientReminderData);
      if (!isDuplicate) {
        await deliverNotification(notification);
        summary.remindersCreated += 1;
        summary.notifications.push(notification);
      } else {
        summary.duplicatesSkipped += 1;
      }
    } catch (err) {
      console.error(
        `[Notification] Failed generating patient reminder for ${appt._id}:`,
        err.message
      );
    }

    // 2. Doctor Reminder
    try {
      const doctorReminderData = {
        recipientId: String(appt.doctorId),
        recipientRole: 'doctor',
        appointmentId: appt._id,
        type: 'APPOINTMENT_REMINDER',
        title: 'Upcoming Patient Appointment Reminder',
        message: `Reminder: You have an appointment with ${patientName} on ${formattedDate}.`,
        details: {
          patientId: String(appt.patientId),
          patientName,
          doctorId: String(appt.doctorId),
          hospitalId: String(appt.hospitalId),
          appointmentDate: appt.date,
          formattedDate,
          issueDescription: appt.issueDescription,
          reminderWindowHours: windowHours,
        },
        deduplicationKey: `reminder_${windowHours}h_doctor_${appt._id}`,
      };

      const { notification, isDuplicate } = await createOrGetNotification(doctorReminderData);
      if (!isDuplicate) {
        await deliverNotification(notification);
        summary.remindersCreated += 1;
        summary.notifications.push(notification);
      } else {
        summary.duplicatesSkipped += 1;
      }
    } catch (err) {
      console.error(
        `[Notification] Failed generating doctor reminder for ${appt._id}:`,
        err.message
      );
    }
  }

  return summary;
};

/**
 * Retrieves notifications for a recipient, sorted newest first.
 */
const getNotificationsForRecipient = async ({
  recipientId,
  unreadOnly = false,
  type,
  limit = 50,
}) => {
  if (!recipientId) throw new Error('recipientId is required');

  const filter = {
    recipientId: String(recipientId),
    suppressed: { $ne: true },
  };

  if (unreadOnly) {
    filter.read = false;
  }

  if (type) {
    filter.type = type;
  }

  const safeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));

  const [notifications, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(safeLimit).lean(),
    Notification.countDocuments({
      recipientId: String(recipientId),
      read: false,
      suppressed: { $ne: true },
    }),
  ]);

  return {
    count: notifications.length,
    unreadCount,
    data: notifications,
  };
};

/**
 * Marks a single notification as read.
 */
const markNotificationAsRead = async (notificationId, recipientId) => {
  if (!mongoose.Types.ObjectId.isValid(notificationId)) {
    return null;
  }

  const filter = { _id: notificationId };
  if (recipientId) {
    filter.recipientId = String(recipientId);
  }

  const updated = await Notification.findOneAndUpdate(
    filter,
    { $set: { read: true, readAt: new Date() } },
    { new: true }
  );

  return updated;
};

/**
 * Marks all notifications for a recipient as read.
 */
const markAllNotificationsAsRead = async (recipientId) => {
  if (!recipientId) throw new Error('recipientId is required');

  const result = await Notification.updateMany(
    { recipientId: String(recipientId), read: false },
    { $set: { read: true, readAt: new Date() } }
  );

  return result.modifiedCount;
};

/**
 * Permanently deletes all notifications for a recipient.
 */
const clearAllNotificationsForRecipient = async (recipientId) => {
  if (!recipientId) throw new Error('recipientId is required');

  const result = await Notification.deleteMany({
    recipientId: String(recipientId),
  });

  return result.deletedCount;
};

/**
 * Purges cancelled appointments whose cancellation date is older than 7 days.
 * Strictly checks status === 'cancelled' so scheduled and completed appointments are never removed.
 */
const cleanupOldCancelledAppointments = async () => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const deleteFilter = {
      status: 'cancelled',
      $or: [
        { cancelledAt: { $lt: sevenDaysAgo } },
        { cancelledAt: null, updatedAt: { $lt: sevenDaysAgo } },
        { cancelledAt: { $exists: false }, updatedAt: { $lt: sevenDaysAgo } },
      ],
    };
    const result = await Appointment.deleteMany(deleteFilter);
    return result.deletedCount || 0;
  } catch (err) {
    console.error('[Cleanup Worker] Error in cleanupOldCancelledAppointments:', err.message);
    return 0;
  }
};

/**
 * Phase 3: Create an idempotent REVIEW_REQUEST notification when a consultation
 * is finalized. Failure-isolated so notification errors never fail completion.
 */
const sendReviewRequestNotification = async ({ appointment }) => {
  if (!appointment || !appointment._id) {
    return null;
  }

  const appointmentId = appointment._id;
  const formattedDate = formatSlotDisplay(appointment.date);

  try {
    const data = {
      recipientId: String(appointment.patientId),
      recipientRole: 'patient',
      appointmentId,
      type: 'REVIEW_REQUEST',
      title: 'How was your consultation?',
      message:
        'Your appointment has been completed. Share your experience by rating your doctor.',
      actionLabel: 'Write a Review',
      details: {
        patientId: String(appointment.patientId),
        patientName: appointment.patientName || 'Patient',
        doctorId: String(appointment.doctorId),
        hospitalId: String(appointment.hospitalId),
        appointmentId: String(appointmentId),
        appointmentDate: appointment.date,
        formattedDate,
        completedAt: appointment.completedAt || new Date(),
        actionLabel: 'Write a Review',
      },
      deduplicationKey: `REVIEW_REQUEST:${appointmentId}`,
    };

    const { notification, isDuplicate } = await createOrGetNotification(data);
    if (!isDuplicate && notification) {
      await deliverNotification(notification);
    }
    return notification;
  } catch (err) {
    console.error(
      `[Notification] Failed to dispatch REVIEW_REQUEST for ${appointmentId}:`,
      err.message
    );
    return null;
  }
};

/**
 * Marks the REVIEW_REQUEST notification for an appointment as read and actioned
 * once the patient submits a review.
 */
const markReviewRequestActioned = async ({ appointmentId, patientId }) => {
  if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
    return null;
  }

  const now = new Date();
  const filter = {
    appointmentId,
    type: 'REVIEW_REQUEST',
  };
  if (patientId) {
    filter.recipientId = String(patientId).trim();
  }

  return Notification.findOneAndUpdate(
    filter,
    {
      $set: {
        read: true,
        readAt: now,
        actioned: true,
        actionedAt: now,
      },
    },
    { new: true }
  );
};

module.exports = {
  formatSlotDisplay,
  createOrGetNotification,
  deliverNotification,
  sendBookingNotifications,
  sendCancellationNotifications,
  sendReviewRequestNotification,
  markReviewRequestActioned,
  processUpcomingReminders,
  getNotificationsForRecipient,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  clearAllNotificationsForRecipient,
  cleanupOldCancelledAppointments,
};
