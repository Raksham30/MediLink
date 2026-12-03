/**
 * Automated Test Suite for Persistent Follow-Up Reminder System
 *
 * Tests:
 * - Timezone conversion (Asia/Kolkata 09:00 -> 03:30 UTC)
 * - No reminder when follow-up disabled or consultation is DRAFT
 * - Reminder created only on finalization
 * - Not sent before due time, sent at/after due time
 * - Duplicate prevention & concurrent worker safety
 * - Retry after notification failure & expired worker lock recovery
 * - Amendment rescheduling & cancellation
 */

const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';

const Consultation = require('../src/models/Consultation');
const FollowUpReminder = require('../src/models/FollowUpReminder');
const OutboxEvent = require('../src/models/OutboxEvent');
const ConsultationAuditLog = require('../src/models/ConsultationAuditLog');
const consultationService = require('../src/services/consultationService');
const appointmentClient = require('../src/services/appointmentClient');
const hospitalClient = require('../src/services/hospitalClient');
const { runReminderPass } = require('../src/jobs/reminderWorker');
const { computeScheduledAtUtc } = require('../src/utils/timezone');

const PREFIX = 'remtest-' + Date.now() + '-' + Math.floor(Math.random() * 10000);
const DOC_1 = `${PREFIX}-doc-1`;
const PAT_1 = `${PREFIX}-pat-1`;
const HOSP_1 = `${PREFIX}-hosp-1`;

let notifFailMode = false;
let notifCalls = 0;
const notifStore = new Map();

before(async () => {
  hospitalClient.getHospitalSummary = async () => ({
    hospitalName: 'MediLink General Hospital',
    timezone: 'Asia/Kolkata',
    doctorName: 'Dr. Reminder',
    doctorSpecialization: 'General Medicine',
  });

  appointmentClient.markConsultationCompleted = async (id) => ({ _id: id, status: 'completed' });
  appointmentClient.createNotification = async (payload) => {
    if (notifFailMode) {
      throw new Error('Notification service temporarily down');
    }
    if (notifStore.has(payload.deduplicationKey)) {
      return notifStore.get(payload.deduplicationKey);
    }
    notifCalls += 1;
    const doc = { _id: `notif_${notifCalls}`, ...payload };
    notifStore.set(payload.deduplicationKey, doc);
    return doc;
  };

  const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/consultation-db';
  if (mongoose.connection.readyState === 0) {
    await mongoose.connect(mongoUri);
  }
  await Promise.all([
    Consultation.syncIndexes(),
    FollowUpReminder.syncIndexes(),
    OutboxEvent.syncIndexes(),
  ]);
});

beforeEach(() => {
  notifFailMode = false;
});

after(async () => {
  try {
    await Consultation.deleteMany({ doctorId: DOC_1 });
    await FollowUpReminder.deleteMany({ doctorId: DOC_1 });
    await OutboxEvent.deleteMany({ consultationId: { $exists: true } });
    await ConsultationAuditLog.deleteMany({ actorId: DOC_1 });
  } catch (err) {
    console.error('Cleanup error:', err.message);
  }
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

describe('Persistent Follow-Up Reminder System', () => {
  test('1. Timezone conversion schedules 09:00 Asia/Kolkata at 03:30 UTC', () => {
    const utc = computeScheduledAtUtc('2026-12-20', '09:00', 'Asia/Kolkata');
    assert.equal(utc.toISOString(), '2026-12-20T03:30:00.000Z');
  });

  test('2. No reminder for DRAFT or when follow-up disabled; created only on finalization', async () => {
    const apptId = new mongoose.Types.ObjectId().toString();
    const draft = await consultationService.initializeConsultation({
      appointmentId: apptId,
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      appointmentSnapshot: { appointmentStartAt: new Date('2026-12-01T10:00:00Z') },
    });

    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().split('T')[0];

    // Save draft with followUp enabled -> NO reminder scheduled yet
    await consultationService.saveDraft({
      consultationId: draft._id,
      doctorId: DOC_1,
      expectedVersion: 1,
      payload: {
        symptoms: 'Cough',
        followUp: { required: true, revisitDate: futureDate, timezone: 'Asia/Kolkata' },
      },
    });
    const draftReminders = await FollowUpReminder.find({ consultationId: String(draft._id) });
    assert.equal(draftReminders.length, 0);

    // Complete with followUp disabled -> NO reminder scheduled
    const apptId2 = new mongoose.Types.ObjectId().toString();
    const draft2 = await consultationService.initializeConsultation({
      appointmentId: apptId2,
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      appointmentSnapshot: { appointmentStartAt: new Date('2026-12-01T10:00:00Z') },
    });
    await consultationService.completeConsultation({
      consultationId: draft2._id,
      doctorId: DOC_1,
      payload: {
        symptoms: 'Resolved mild headache',
        noMedicationPrescribed: true,
        followUp: { required: false },
      },
    });
    const noFuReminders = await FollowUpReminder.find({ consultationId: String(draft2._id) });
    assert.equal(noFuReminders.length, 0);
  });

  test('3. Due-time enforcement, duplicate prevention, and concurrent worker safety', async () => {
    const apptId = new mongoose.Types.ObjectId().toString();
    const consultDate = new Date('2026-12-05T10:00:00Z');
    const revisitDate = '2026-12-12';

    const cons = await consultationService.initializeConsultation({
      appointmentId: apptId,
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      appointmentSnapshot: { appointmentStartAt: consultDate },
    });

    await consultationService.completeConsultation({
      consultationId: cons._id,
      doctorId: DOC_1,
      now: consultDate,
      payload: {
        symptoms: 'Chronic hypertension follow-up',
        noMedicationPrescribed: true,
        followUp: {
          required: true,
          revisitDate,
          timezone: 'Asia/Kolkata',
          reason: 'BP check',
        },
      },
    });

    const reminder = await FollowUpReminder.findOne({ consultationId: String(cons._id) });
    assert.ok(reminder);
    assert.equal(reminder.status, 'PENDING');
    assert.equal(reminder.scheduledAt.toISOString(), '2026-12-12T03:30:00.000Z');

    // Before due time -> NOT sent
    const beforeDue = await runReminderPass({ now: new Date('2026-12-12T03:29:00.000Z') });
    assert.equal(beforeDue.sent, 0);

    // At due time with two concurrent workers -> sent exactly once
    const callsBefore = notifCalls;
    const [w1, w2] = await Promise.all([
      runReminderPass({ now: new Date('2026-12-12T03:30:00.000Z') }),
      runReminderPass({ now: new Date('2026-12-12T03:30:00.000Z') }),
    ]);
    assert.equal(w1.sent + w2.sent, 1);
    assert.equal(notifCalls - callsBefore, 1);

    // Subsequent pass sends 0 duplicates
    const w3 = await runReminderPass({ now: new Date('2026-12-12T04:00:00.000Z') });
    assert.equal(w3.sent, 0);

    const sentReminder = await FollowUpReminder.findById(reminder._id);
    assert.equal(sentReminder.status, 'SENT');
    assert.ok(sentReminder.notificationId);
  });

  test('4. Retry after failure, expired lock recovery, and amendment rescheduling/cancellation', async () => {
    const apptId = new mongoose.Types.ObjectId().toString();
    const consultDate = new Date('2026-12-05T10:00:00Z');
    const revisit1 = '2026-12-15';
    const revisit2 = '2026-12-18';

    const cons = await consultationService.initializeConsultation({
      appointmentId: apptId,
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      appointmentSnapshot: { appointmentStartAt: consultDate },
    });

    await consultationService.completeConsultation({
      consultationId: cons._id,
      doctorId: DOC_1,
      now: consultDate,
      payload: {
        symptoms: 'Diabetes review',
        noMedicationPrescribed: true,
        followUp: { required: true, revisitDate: revisit1, timezone: 'Asia/Kolkata' },
      },
    });

    // Simulate notification failure -> scheduled for retry
    notifFailMode = true;
    const failPass = await runReminderPass({ now: new Date('2026-12-15T03:30:00.000Z') });
    assert.equal(failPass.retried, 1);

    // Simulate expired worker lock (crashed worker)
    await FollowUpReminder.findOneAndUpdate(
      { consultationId: String(cons._id) },
      {
        $set: {
          status: 'PROCESSING',
          lockedUntil: new Date('2026-12-15T03:31:00.000Z'),
          nextRetryAt: null,
        },
      }
    );

    // Recover after lock expiry
    notifFailMode = false;
    const recoveredPass = await runReminderPass({ now: new Date('2026-12-15T03:35:00.000Z') });
    assert.equal(recoveredPass.sent, 1);

    // Test amendment rescheduling & cancellation on a fresh unsent reminder
    const apptId2 = new mongoose.Types.ObjectId().toString();
    const cons2 = await consultationService.initializeConsultation({
      appointmentId: apptId2,
      patientId: PAT_1,
      doctorId: DOC_1,
      hospitalId: HOSP_1,
      appointmentSnapshot: { appointmentStartAt: consultDate },
    });
    await consultationService.completeConsultation({
      consultationId: cons2._id,
      doctorId: DOC_1,
      now: consultDate,
      payload: {
        symptoms: 'Asthma check',
        noMedicationPrescribed: true,
        followUp: { required: true, revisitDate: revisit1, timezone: 'Asia/Kolkata' },
      },
    });

    // Amend to new revisit date -> old PENDING cancelled, new PENDING created
    await consultationService.amendConsultation({
      consultationId: cons2._id,
      doctorId: DOC_1,
      now: consultDate,
      reason: 'Rescheduling revisit by 3 days',
      updates: {
        followUp: { required: true, revisitDate: revisit2, timezone: 'Asia/Kolkata' },
      },
    });
    const allForCons2 = await FollowUpReminder.find({ consultationId: String(cons2._id) });
    assert.equal(allForCons2.filter((r) => r.status === 'CANCELLED').length, 1);
    const activeNew = allForCons2.find((r) => r.status === 'PENDING');
    assert.equal(activeNew.revisitDate, revisit2);

    // Amend to disable follow-up -> PENDING cancelled
    await consultationService.amendConsultation({
      consultationId: cons2._id,
      doctorId: DOC_1,
      now: consultDate,
      reason: 'Follow-up no longer needed',
      updates: {
        followUp: { required: false },
      },
    });
    const pendingAfterCancel = await FollowUpReminder.find({
      consultationId: String(cons2._id),
      status: 'PENDING',
    });
    assert.equal(pendingAfterCancel.length, 0);
  });
});
