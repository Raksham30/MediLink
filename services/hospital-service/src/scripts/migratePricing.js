/**
 * Idempotent migration / backfill script for hierarchical consultation pricing.
 *
 * - Existing hospitals without `defaultFee` receive `200` paise (₹2.00).
 * - Existing categories without `defaultFee` receive `null` (inherit hospital default).
 * - Existing doctors without `consultationFee` receive `null` (inherit category/hospital).
 * - Preserves all existing explicit pricing values.
 * - Never deletes or recreates existing database records.
 *
 * Can be run standalone via `npm run migrate:pricing` or called safely on startup.
 */
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');
const { DEFAULT_CONSULTATION_FEE_PAISE, syncCategoriesAndDepartments } = require('../utils/pricing');

async function migrateHospitalPricing() {
  const hospitals = await Hospital.find({});
  let updatedCount = 0;

  for (const hospital of hospitals) {
    let changed = false;

    if (hospital.defaultFee === undefined || hospital.defaultFee === null) {
      hospital.defaultFee = DEFAULT_CONSULTATION_FEE_PAISE;
      changed = true;
    }

    const beforeCategories = JSON.stringify(
      (hospital.categories || []).map((c) => ({
        name: c.name,
        defaultFee: c.defaultFee ?? null,
      }))
    );

    syncCategoriesAndDepartments(hospital);

    const afterCategories = JSON.stringify(
      (hospital.categories || []).map((c) => ({
        name: c.name,
        defaultFee: c.defaultFee ?? null,
      }))
    );

    if (beforeCategories !== afterCategories) {
      changed = true;
    }

    for (const doctor of hospital.doctors || []) {
      if (doctor.consultationFee === undefined) {
        doctor.consultationFee = null;
        changed = true;
      }
    }

    if (changed) {
      await hospital.save();
      updatedCount += 1;
    }
  }

  console.log(
    `[migration] Pricing backfill checked ${hospitals.length} hospital(s); updated ${updatedCount}.`
  );
  return { totalChecked: hospitals.length, updatedCount };
}

module.exports = migrateHospitalPricing;

if (require.main === module) {
  require('dotenv').config();

  (async () => {
    try {
      const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
      await mongoose.connect(mongoUri);
      console.log(`[migration] Connected to Hospital DB`);
      const result = await migrateHospitalPricing();
      await mongoose.disconnect();
      console.log(
        `[migration] Completed successfully: ${result.updatedCount}/${result.totalChecked} hospital(s) updated.`
      );
      process.exit(0);
    } catch (error) {
      console.error('[migration] Pricing backfill failed:', error.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}
