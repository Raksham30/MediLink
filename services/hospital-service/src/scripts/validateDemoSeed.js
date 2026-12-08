require('dotenv').config();
const mongoose = require('mongoose');
const Hospital = require('../models/Hospital');

async function validateDemoSeedInDb() {
  const demoHospitals = await Hospital.find({ isDemo: true, isArchived: { $ne: true } }).lean();
  const byState = {};
  const byCity = {};
  const byCategory = {};
  let totalDoctors = 0;
  const issues = [];

  for (const h of demoHospitals) {
    byState[h.stateCode || 'UNKNOWN'] = (byState[h.stateCode || 'UNKNOWN'] || 0) + 1;
    byCity[h.cityId || 'unknown'] = (byCity[h.cityId || 'unknown'] || 0) + 1;

    const activeDoctors = (h.doctors || []).filter((d) => d.isActive !== false);
    totalDoctors += activeDoctors.length;

    if (activeDoctors.length === 0) {
      issues.push(`Hospital ${h.demoHospitalCode || h._id} has 0 active doctors`);
    }

    for (const c of h.categories || []) {
      byCategory[c.name] = (byCategory[c.name] || 0) + 1;
      const hasDocInCat = activeDoctors.some(
        (d) => (d.specialization || '').toLowerCase() === (c.name || '').toLowerCase()
      );
      if (!hasDocInCat) {
        issues.push(`Hospital ${h.demoHospitalCode || h._id} category "${c.name}" has 0 active doctors`);
      }
    }

    if (h.location && Array.isArray(h.location.coordinates)) {
      const [lng, lat] = h.location.coordinates;
      if (lat < 6.5 || lat > 37.5 || lng < 68 || lng > 97.5 || (lat === 0 && lng === 0)) {
        issues.push(`Hospital ${h.demoHospitalCode || h._id} has invalid coordinates [${lng}, ${lat}]`);
      }
    }
  }

  return {
    valid: issues.length === 0,
    totalDemoHospitals: demoHospitals.length,
    totalDemoDoctors: totalDoctors,
    statesCount: Object.keys(byState).length,
    citiesCount: Object.keys(byCity).length,
    byState,
    byCity,
    byCategory,
    issues,
  };
}

if (require.main === module) {
  (async () => {
    try {
      await mongoose.connect(process.env.MONGO_URI);
      const report = await validateDemoSeedInDb();
      console.log('[seed:demo:validate]', JSON.stringify(report, null, 2));
      await mongoose.disconnect();
      process.exit(report.valid ? 0 : 1);
    } catch (err) {
      console.error('[seed:demo:validate] Error:', err.message);
      process.exit(1);
    }
  })();
}

module.exports = { validateDemoSeedInDb };
