const fs = require('fs');
const path = require('path');

const INDIA_LAT_MIN = 6.5;
const INDIA_LAT_MAX = 37.5;
const INDIA_LNG_MIN = 68.0;
const INDIA_LNG_MAX = 97.5;
const MAX_LOCALITY_RADIUS_KM = 30;

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validateLocationsDataset(dataset) {
  const errors = [];
  if (!dataset || !Array.isArray(dataset.states) || dataset.states.length === 0) {
    return { valid: false, errors: ['Dataset has no states array'] };
  }

  const seenStateCodes = new Set();
  const seenCityIds = new Set();
  let totalCities = 0;
  let totalLocalities = 0;
  let totalTargetHospitals = 0;

  // Verify Chandigarh is a UT, not under Punjab or Haryana
  const chState = dataset.states.find((s) => s.stateCode === 'CH');
  if (!chState || chState.type !== 'ut') {
    errors.push('Chandigarh (CH) must be mapped as a Union Territory (type: "ut")');
  }

  for (const st of dataset.states) {
    if (!st.stateCode || !st.name) {
      errors.push(`Invalid state entry: ${JSON.stringify(st)}`);
      continue;
    }
    if (seenStateCodes.has(st.stateCode)) {
      errors.push(`Duplicate stateCode: ${st.stateCode}`);
    }
    seenStateCodes.add(st.stateCode);

    for (const city of st.cities || []) {
      totalCities += 1;
      totalTargetHospitals += city.targetHospitalCount || 0;

      if (st.stateCode === 'PB' || st.stateCode === 'HR') {
        if (city.cityId === 'chandigarh' || String(city.name).toLowerCase() === 'chandigarh') {
          errors.push(`Chandigarh must not be placed under ${st.stateCode}`);
        }
      }

      if (seenCityIds.has(city.cityId)) {
        errors.push(`Duplicate cityId: ${city.cityId}`);
      }
      seenCityIds.add(city.cityId);

      if (
        typeof city.lat !== 'number' ||
        typeof city.lng !== 'number' ||
        city.lat < INDIA_LAT_MIN ||
        city.lat > INDIA_LAT_MAX ||
        city.lng < INDIA_LNG_MIN ||
        city.lng > INDIA_LNG_MAX
      ) {
        errors.push(`City ${city.name} (${city.cityId}) out of India bounds: [${city.lat}, ${city.lng}]`);
      }

      const seenLocalities = new Set();
      for (const loc of city.localities || []) {
        totalLocalities += 1;
        const locKey = `${city.cityId}:${String(loc.name).trim().toLowerCase()}`;
        if (seenLocalities.has(locKey)) {
          errors.push(`Duplicate locality in ${city.cityId}: ${loc.name}`);
        }
        seenLocalities.add(locKey);

        if (
          typeof loc.lat !== 'number' ||
          typeof loc.lng !== 'number' ||
          loc.lat < INDIA_LAT_MIN ||
          loc.lat > INDIA_LAT_MAX ||
          loc.lng < INDIA_LNG_MIN ||
          loc.lng > INDIA_LNG_MAX
        ) {
          errors.push(`Locality ${loc.name} in ${city.cityId} out of India bounds`);
        }

        const dist = haversineKm(city.lat, city.lng, loc.lat, loc.lng);
        if (dist > MAX_LOCALITY_RADIUS_KM) {
          errors.push(
            `Locality ${loc.name} in ${city.cityId} is ${dist.toFixed(1)} km from city reference point (max ${MAX_LOCALITY_RADIUS_KM} km)`
          );
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    stats: {
      states: dataset.states.length,
      cities: totalCities,
      localities: totalLocalities,
      totalTargetHospitals,
    },
  };
}

if (require.main === module) {
  const filePath = path.join(__dirname, '../data/indianLocations.json');
  const dataset = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const result = validateLocationsDataset(dataset);
  console.log('indianLocations.json validation:', JSON.stringify(result, null, 2));
  if (!result.valid) {
    process.exit(1);
  }
}

module.exports = {
  INDIA_LAT_MIN,
  INDIA_LAT_MAX,
  INDIA_LNG_MIN,
  INDIA_LNG_MAX,
  MAX_LOCALITY_RADIUS_KM,
  haversineKm,
  validateLocationsDataset,
};
