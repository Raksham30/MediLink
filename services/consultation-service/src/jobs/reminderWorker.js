const FollowUpReminder = require('../models/FollowUpReminder');
const appointmentClient = require('../services/appointmentClient');

const LOCK_DURATION_MS = 2 * 60 * 1000; // 2-minute worker lease
const MAX_ATTEMPTS = 10;

/**
 * Atomically claims and processes due follow-up reminders.
 * Survives server restarts, concurrent workers, and temporary notification outages.
 * Never includes sensitive clinical content (symptoms/diagnoses/medicines) in notifications.
 */
async function runReminderPass({ now = new Date(), batchSize = 20 } = {}) {
  const refTime = now instanceof Date ? now : new Date(now);
  const summary = {
    claimed: 0,
    sent: 0,
    retried: 0,
    failed: 0,
  };

  for (let i = 0; i < batchSize; i++) {
    const lockUntil = new Date(refTime.getTime() + LOCK_DURATION_MS);

    // Atomically claim one eligible reminder (including expired PROCESSING locks)
    const reminder = await FollowUpReminder.findOneAndUpdate(
      {
        scheduledAt: { $lte: refTime },
        $or: [
          {
            status: 'PENDING',
            $and: [
              { $or: [{ nextRetryAt: null }, { nextRetryAt: { $lte: refTime } }] },
              { $or: [{ lockedUntil: null }, { lockedUntil: { $lte: refTime } }] },
            ],
          },
          {
            status: 'PROCESSING',
            lockedUntil: { $lte: refTime },
          },
        ],
      },
      {
        $set: {
          status: 'PROCESSING',
          lockedUntil: lockUntil,
        },
      },
      {
        sort: { scheduledAt: 1 },
        new: true,
      }
    );

    if (!reminder) {
      break;
    }

    summary.claimed += 1;

    try {
      // Idempotent notification creation via deduplicationKey
      const notification = await appointmentClient.createNotification({
        recipientId: reminder.patientId,
        recipientRole: 'patient',
        appointmentId: reminder.appointmentId,
        type: 'FOLLOW_UP_REMINDER',
        title: 'Follow-Up Appointment Reminder',
        message:
          'Your doctor has recommended a follow-up consultation today. Book your next appointment when convenient.',
        details: {
          consultationId: reminder.consultationId,
          hospitalId: reminder.hospitalId,
          doctorId: reminder.doctorId,
          revisitDate: reminder.revisitDate,
          actionLabel: 'Book Follow-Up',
          actionUrl: `/patient/medical-records/${reminder.consultationId}`,
        },
        deduplicationKey: reminder.idempotencyKey,
      });

      await FollowUpReminder.findByIdAndUpdate(reminder._id, {
        $set: {
          status: 'SENT',
          sentAt: refTime,
          notificationId: notification?._id ? String(notification._id) : reminder.notificationId,
          lockedUntil: null,
          lastError: null,
        },
        $inc: { attempts: 1 },
      });

      summary.sent += 1;
    } catch (err) {
      const nextAttempts = (reminder.attempts || 0) + 1;
      const exhausted = nextAttempts >= MAX_ATTEMPTS;
      const backoffMs = Math.min(60, Math.pow(2, nextAttempts)) * 60 * 1000;

      await FollowUpReminder.findByIdAndUpdate(reminder._id, {
        $set: {
          status: exhausted ? 'FAILED' : 'PENDING',
          nextRetryAt: exhausted ? null : new Date(refTime.getTime() + backoffMs),
          lockedUntil: null,
          lastError: err.message,
        },
        $inc: { attempts: 1 },
      });

      if (exhausted) {
        summary.failed += 1;
      } else {
        summary.retried += 1;
      }
    }
  }

  return summary;
}

module.exports = {
  runReminderPass,
};
