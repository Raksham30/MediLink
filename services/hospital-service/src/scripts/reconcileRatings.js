/**
 * Idempotent rating reconciliation script.
 *
 * Rebuilds DoctorRatingSummary aggregates strictly from PUBLISHED DoctorReview
 * records across all doctors.
 *
 * Run via: `npm --prefix services/hospital-service run reconcile:ratings`
 */
const mongoose = require('mongoose');
const { reconcileAll } = require('../services/ratingAggregateService');

module.exports = reconcileAll;

if (require.main === module) {
  require('dotenv').config();

  (async () => {
    try {
      const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
      await mongoose.connect(mongoUri);
      console.log('[reconcile] Connected to Hospital DB');
      const result = await reconcileAll();
      await mongoose.disconnect();
      console.log(
        `[reconcile] Completed successfully: reconciled ${result.totalDoctorsReconciled} doctor(s).`
      );
      process.exit(0);
    } catch (error) {
      console.error('[reconcile] Rating reconciliation failed:', error.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}
