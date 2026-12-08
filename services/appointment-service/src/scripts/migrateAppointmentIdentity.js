/**
 * Idempotent migration script to backfill Phase 4A identity fields on
 * historical Appointment and SlotHold records.
 *
 * - Backfills missing patientType/bookedByUserId/patientUserId/paymentOwnerUserId
 *   as SELF (booker = patient = payer = existing patientId).
 * - Never invents dependents.
 * - Preserves all _id, payment references, records, and reviews.
 * - Supports `--dry-run` to report affected counts without writing.
 *
 * Run via:
 *   node src/scripts/migrateAppointmentIdentity.js --dry-run
 *   npm --prefix services/appointment-service run migrate:identity
 */
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const SlotHold = require('../models/SlotHold');

const MISSING_IDENTITY_FILTER = {
  $or: [
    { patientType: { $exists: false } },
    { patientType: null },
    { bookedByUserId: { $exists: false } },
    { bookedByUserId: null },
    { paymentOwnerUserId: { $exists: false } },
    { paymentOwnerUserId: null },
  ],
};

function buildSelfBackfillUpdate(doc) {
  const ownerId = String(doc.bookedByUserId || doc.patientId);
  const fullName =
    (doc.patientSnapshot?.fullName && doc.patientSnapshot.fullName.trim()) ||
    (doc.patientName && doc.patientName.trim()) ||
    '';

  return {
    $set: {
      patientType: 'SELF',
      bookedByUserId: ownerId,
      patientUserId: ownerId,
      dependentId: null,
      paymentOwnerUserId: ownerId,
      'patientSnapshot.fullName': fullName,
      'patientSnapshot.relationship':
        doc.patientSnapshot?.relationship || 'Self',
    },
  };
}

async function migrateCollection(Model, { dryRun = false } = {}) {
  const docs = await Model.find(MISSING_IDENTITY_FILTER)
    .select('_id patientId patientName bookedByUserId patientType paymentOwnerUserId patientSnapshot')
    .lean();

  if (dryRun || docs.length === 0) {
    return {
      matched: docs.length,
      modified: 0,
      dryRun,
    };
  }

  const ops = docs
    .filter((doc) => doc.patientId)
    .map((doc) => ({
      updateOne: {
        filter: { _id: doc._id },
        update: buildSelfBackfillUpdate(doc),
      },
    }));

  if (ops.length === 0) {
    return { matched: docs.length, modified: 0, dryRun: false };
  }

  const result = await Model.bulkWrite(ops, { ordered: false });
  return {
    matched: docs.length,
    modified: result.modifiedCount ?? ops.length,
    dryRun: false,
  };
}

async function migrateAppointmentIdentity({ dryRun = false } = {}) {
  const [appointments, slotHolds] = await Promise.all([
    migrateCollection(Appointment, { dryRun }),
    migrateCollection(SlotHold, { dryRun }),
  ]);

  return {
    dryRun,
    appointments,
    slotHolds,
  };
}

module.exports = {
  migrateAppointmentIdentity,
  MISSING_IDENTITY_FILTER,
  buildSelfBackfillUpdate,
};

if (require.main === module) {
  require('dotenv').config();
  const dryRun = process.argv.includes('--dry-run');

  (async () => {
    try {
      const mongoUri =
        process.env.MONGO_URI || 'mongodb://localhost:27017/appointment-db';
      await mongoose.connect(mongoUri);
      console.log(
        `[migrate:identity] Connected to Appointment DB (dryRun=${dryRun})`
      );
      const report = await migrateAppointmentIdentity({ dryRun });
      console.log(
        `[migrate:identity] Appointments: matched=${report.appointments.matched}, modified=${report.appointments.modified}`
      );
      console.log(
        `[migrate:identity] SlotHolds: matched=${report.slotHolds.matched}, modified=${report.slotHolds.modified}`
      );
      await mongoose.disconnect();
      process.exit(0);
    } catch (error) {
      console.error('[migrate:identity] Failed:', error.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}
