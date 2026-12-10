/**
 * Idempotent migration script to backfill Phase 4C identity fields on
 * historical Consultation and FollowUpReminder records as SELF.
 *
 * Run via:
 *   node src/scripts/migrateConsultationIdentity.js --dry-run
 */
const mongoose = require('mongoose');
const Consultation = require('../models/Consultation');
const FollowUpReminder = require('../models/FollowUpReminder');

const MISSING_FILTER = {
  $or: [
    { patientType: { $exists: false } },
    { patientType: null },
    { bookedByUserId: { $exists: false } },
    { bookedByUserId: null },
  ],
};

async function migrateConsultationIdentity({ dryRun = false } = {}) {
  const [consultations, reminders] = await Promise.all([
    Consultation.find(MISSING_FILTER).select('_id patientUserId bookedByUserId').lean(),
    FollowUpReminder.find(MISSING_FILTER).select('_id bookedByUserId').lean(),
  ]);

  if (dryRun) {
    return {
      dryRun: true,
      consultations: { matched: consultations.length, modified: 0 },
      reminders: { matched: reminders.length, modified: 0 },
    };
  }

  let consultModified = 0;
  if (consultations.length > 0) {
    const ops = consultations
      .filter((c) => c.bookedByUserId || c.patientUserId)
      .map((c) => {
        const owner = String(c.bookedByUserId || c.patientUserId);
        return {
          updateOne: {
            filter: { _id: c._id },
            update: {
              $set: {
                patientType: 'SELF',
                bookedByUserId: owner,
                patientUserId: owner,
                dependentId: null,
              },
            },
          },
        };
      });
    if (ops.length > 0) {
      const res = await Consultation.bulkWrite(ops, { ordered: false });
      consultModified = res.modifiedCount ?? ops.length;
    }
  }

  let reminderModified = 0;
  if (reminders.length > 0) {
    const ops = reminders
      .filter((r) => r.bookedByUserId)
      .map((r) => ({
        updateOne: {
          filter: { _id: r._id },
          update: {
            $set: {
              patientType: 'SELF',
              dependentId: null,
            },
          },
        },
      }));
    if (ops.length > 0) {
      const res = await FollowUpReminder.bulkWrite(ops, { ordered: false });
      reminderModified = res.modifiedCount ?? ops.length;
    }
  }

  return {
    dryRun: false,
    consultations: { matched: consultations.length, modified: consultModified },
    reminders: { matched: reminders.length, modified: reminderModified },
  };
}

module.exports = { migrateConsultationIdentity };

if (require.main === module) {
  require('dotenv').config();
  const dryRun = process.argv.includes('--dry-run');
  (async () => {
    try {
      const mongoUri =
        process.env.MONGO_URI || 'mongodb://localhost:27017/consultation-db';
      await mongoose.connect(mongoUri);
      const report = await migrateConsultationIdentity({ dryRun });
      console.log('[migrate:consultation-identity]', JSON.stringify(report));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('[migrate:consultation-identity] Failed:', err.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}
