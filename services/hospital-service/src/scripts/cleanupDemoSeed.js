require('dotenv').config();
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');

async function cleanupDemoSeed({ confirm = false, referencedHospitalIds = new Set() } = {}) {
  const demoHospitals = await Hospital.find({ isDemo: true }).select('_id demoHospitalCode name isArchived').lean();
  const toArchive = [];
  const toDelete = [];

  for (const h of demoHospitals) {
    if (referencedHospitalIds.has(String(h._id))) {
      toArchive.push(h._id);
    } else {
      toDelete.push(h._id);
    }
  }

  if (!confirm) {
    return {
      dryRun: true,
      totalDemoHospitals: demoHospitals.length,
      wouldArchiveCount: toArchive.length,
      wouldDeleteCount: toDelete.length,
      message: 'Dry-run only. Pass --confirm to execute demo cleanup.',
    };
  }

  let archivedCount = 0;
  let deletedCount = 0;

  if (toArchive.length > 0) {
    const res = await Hospital.updateMany(
      { _id: { $in: toArchive }, isDemo: true },
      { $set: { isActive: false, isArchived: true } }
    );
    archivedCount = res.modifiedCount || 0;
  }

  if (toDelete.length > 0) {
    const res = await Hospital.deleteMany({ _id: { $in: toDelete }, isDemo: true });
    deletedCount = res.deletedCount || 0;
  }

  return {
    dryRun: false,
    totalDemoHospitals: demoHospitals.length,
    archivedCount,
    deletedCount,
  };
}

if (require.main === module) {
  const confirm = process.argv.includes('--confirm');
  (async () => {
    try {
      await mongoose.connect(process.env.MONGO_URI);
      // Optionally check appointment service internal API for referenced hospitalIds if reachable
      const referenced = new Set();
      const result = await cleanupDemoSeed({ confirm, referencedHospitalIds: referenced });
      console.log('[seed:demo:cleanup]', JSON.stringify(result, null, 2));
      await mongoose.disconnect();
      process.exit(0);
    } catch (err) {
      console.error('[seed:demo:cleanup] Error:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = { cleanupDemoSeed };
