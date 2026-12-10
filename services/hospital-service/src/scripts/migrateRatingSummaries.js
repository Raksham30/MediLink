/**
 * Idempotent backfill script for default doctor rating summaries.
 *
 * - Existing doctors without a DoctorRatingSummary receive default empty counts
 *   (ratingSum: 0, totalReviews: 0, averageRating: null, ratingDistribution: {1..5: 0}).
 * - Never overwrites or fabricates ratings for doctors with existing summaries.
 *
 * Run via: `npm --prefix services/hospital-service run migrate:ratings`
 */
const mongoose = require('mongoose');
const { backfillDefaultSummaries } = require('../services/ratingAggregateService');

module.exports = backfillDefaultSummaries;

if (require.main === module) {
  require('dotenv').config();

  (async () => {
    try {
      const mongoUri = process.env.MONGO_URI || 'mongodb://localhost:27017/hospital-db';
      await mongoose.connect(mongoUri);
      console.log('[migration] Connected to Hospital DB');
      const result = await backfillDefaultSummaries();
      await mongoose.disconnect();
      console.log(
        `[migration] Completed successfully: checked ${result.totalChecked} doctor(s), initialized ${result.insertedCount}.`
      );
      process.exit(0);
    } catch (error) {
      console.error('[migration] Rating summary backfill failed:', error.message);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    }
  })();
}
